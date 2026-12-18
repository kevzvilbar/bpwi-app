'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fmtTimeManila, formatShortDayDate } from '@/lib/date';
import { isValidCoordinate } from '@/lib/route-footprints';
import PaviaShiftHistory from './pavia-plant/PaviaShiftHistory';
import SiteActivityHistory from './SiteActivityHistory';
import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';
import { formatTelemetrySummary } from '@/lib/activity-telemetry';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';
import MiniLocationMap, { type MiniMapPoint } from '@/components/MiniLocationMap';
import {
  CONSUMABLE_CATEGORY_LABELS, formatInventoryQtyWithPack, MOVEMENT_TYPE_LABELS,
  type ConsumableItemRow, type ConsumableMovementRow, type SiteInventorySummary, type StockStatus,
} from '@/lib/inventory';
import { formatConsumableNoteDisplay } from '@/lib/consumable-movement-notes';
import { buildDailyChlorineUseSeries, buildDailyCountSeries } from '@/lib/sparklines';
import { isPaviaPlantSite } from '@/lib/chemical-dosing';
import { buildSiteDetailTabs, extractSitePhotos, matchesSiteName, resolveSiteDetailTab, siteHref, type SiteDetailTabId } from '@/lib/site-detail';
import { resolvePumpVfdConfig } from '@/lib/pump-vfd';
import SitePumpFrequencyPanel from '@/components/pump/SitePumpFrequencyPanel';
import { formatSiteTypeBadge, SERVICE_AREAS, type RealServiceAreaCode } from '@/lib/site-topology';
import PaviaProcessFlowDiagram from '@/components/pavia-plant/PaviaProcessFlowDiagram';
import WaterQualityTrendChart from '@/components/WaterQualityTrendChart';
import {
  buildSiteWaterQualitySummary,
  DEFAULT_PAVIA_TARGET_TURBIDITY_NTU,
  PNSDW_MAX_TDS_PPM,
  PNSDW_MAX_TURBIDITY_NTU,
} from '@/lib/water-quality';
import {
  AlertBanner,
  Badge,
  ChipButton,
  EmptyState,
  PageHeader,
  SegmentedTabs,
  Sparkline,
  type BadgeTone,
} from '@/components/ui';

export interface SiteChildSummary {
  name: string;
  siteType: string;
  tankType: string;
  isActive: boolean;
  notes?: string | null;
}

export interface SiteDetailMeta {
  siteType: string;
  tankType: string;
  serviceAreaCode: RealServiceAreaCode | null;
  networkGroup: string | null;
  isActive: boolean;
  notes?: string | null;
  parentSiteName?: string | null;
  inventoryRollupSiteName?: string | null;
  childSites?: SiteChildSummary[];
}

export interface SitePmTask {
  id: string;
  activity_type: string;
  title: string;
  locations: string[];
  asset: string | null;
  assigned_operator_ids: string[];
  scheduled_date: string;
  status: string;
  completed_at: string | null;
  remarks: string | null;
}

export interface SiteDetailViewProps {
  siteName: string;
  today: string;
  operatorView?: boolean;
  allSites: string[];
  activities: DailyActivityRow[];
  operators: Array<{ id: string; full_name: string }>;
  areas: Array<{ id: string; code: string; name: string | null }>;
  siteInventory: SiteInventorySummary | null;
  itemById: Record<string, ConsumableItemRow>;
  movements: ConsumableMovementRow[];
  pmTasks: SitePmTask[];
  siteMeta?: SiteDetailMeta;
  /** `?tab=` from the URL (deep link). */
  initialTab?: string;
}

const STOCK_TONE: Record<StockStatus, BadgeTone> = {
  ok: 'ok',
  low: 'warn',
  out: 'danger',
  discrepancy: 'danger',
};

const STOCK_LABEL: Record<StockStatus, string> = {
  ok: 'OK',
  low: 'Low',
  out: 'Out',
  discrepancy: 'Discrepancy',
};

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
  const [wqRange, setWqRange] = useState<'30d' | '90d' | 'all'>('90d');

  const opById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);
  const areaById = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const photos = useMemo(() => extractSitePhotos(activities), [activities]);
  const gpsPoints = useMemo<MiniMapPoint[]>(() => {
    const seen = new Set<string>();
    const pts: MiniMapPoint[] = [];
    for (const a of activities) {
      if (a.gps_lat == null || a.gps_lng == null || !isValidCoordinate(a.gps_lat, a.gps_lng)) continue;
      const key = `${a.gps_lat.toFixed(4)},${a.gps_lng.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const def = ACTIVITY_BY_ID[a.activity_type];
      pts.push({
        lat: a.gps_lat,
        lng: a.gps_lng,
        label: `${siteName} · ${def?.shortLabel ?? a.activity_type} (${formatShortDayDate(a.activity_date)})`,
        color: def?.color,
      });
      if (pts.length >= 20) break;
    }
    return pts;
  }, [activities, siteName]);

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

  const waterQuality = useMemo(
    () =>
      buildSiteWaterQualitySummary({
        siteName,
        activities,
        maxDays: wqRange === '30d' ? 30 : wqRange === '90d' ? 90 : null,
        today,
      }),
    [siteName, activities, wqRange, today],
  );

  const openPms = useMemo(() => pmTasks.filter((t) => t.status !== 'done'), [pmTasks]);
  const overduePms = useMemo(() => openPms.filter((t) => t.scheduled_date < today), [openPms, today]);

  const stockBalances = siteInventory?.balances ?? [];
  const stockIssues = (siteInventory?.lowCount ?? 0) + (siteInventory?.outCount ?? 0) + (siteInventory?.discrepancyCount ?? 0);

  function renderActivitiesBlock(limit?: number) {
    const slice = limit ? activities.slice(0, limit) : activities;
    if (slice.length === 0) {
      return <EmptyState minHeight={110} title="No field logs recorded for this site (last 90d)" />;
    }
    return (
      <div className="stack-xs">
        {slice.map((act) => {
          const def = ACTIVITY_BY_ID[act.activity_type];
          const area = act.area_code_id ? areaById.get(act.area_code_id) : undefined;
          const leadName = act.lead_operator_id ? opById.get(act.lead_operator_id)?.full_name : undefined;
          const telemetry = formatTelemetrySummary(act);
          const statusTone: BadgeTone = act.status === 'verified' ? 'ok' : act.status === 'flagged' ? 'danger' : 'info';
          return (
            <div
              key={act.id}
              className="card-pad-sm stack-xs"
              style={{ borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--surface)' }}
            >
              <div className="row-between-wrap u-gap-6px">
                <div className="row-xs">
                  <span
                    aria-hidden="true"
                    style={{ width: 7, height: 7, borderRadius: 999, background: def?.color ?? 'var(--primary)' }}
                  />
                  <strong className="u-font-size-13px">{def?.label ?? act.activity_type}</strong>
                  {act.site_or_well && !matchesSiteName(act.site_or_well, siteName) && (
                    <Link href={siteHref(act.site_or_well)} style={{ textDecoration: 'none' }}>
                      <Badge size="sm" tone="info">{act.site_or_well}</Badge>
                    </Link>
                  )}
                  {area && <Badge size="sm" tone="neutral">{area.code}</Badge>}
                </div>
                <div className="row-xs">
                  <span className="text-secondary-xs tabular-nums">
                    {formatShortDayDate(act.activity_date)} · {fmtTimeManila(act.completed_at ?? act.created_at)}
                  </span>
                  <Badge size="sm" tone={statusTone}>
                    {act.status.charAt(0).toUpperCase() + act.status.slice(1)}
                  </Badge>
                </div>
              </div>
              <div className="text-secondary-xs">Lead: {leadName ?? 'Unspecified'}</div>
              {telemetry.length > 0 && (
                <div className="text-xs tabular-nums u-color-var-text-secondary">
                  {telemetry.slice(0, 3).join(' · ')}
                </div>
              )}
              {act.notes && <div className="text-xs">{act.notes}</div>}
              {act.review_note && (
                <div className="alert alert-danger card-pad-xs text-xs">
                  <span>
                    <b>{act.status === 'submitted' ? 'Prior Supervisor Note:' : 'Supervisor Note:'}</b> {act.review_note}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  function renderStockBlock() {
    if (stockBalances.length === 0) {
      return (
        <div className="stack-xs">
          {siteMeta?.inventoryRollupSiteName && (
            <div className="text-secondary-xs">
              Consumable stock &amp; chlorine roll up to{' '}
              <Link
                href={siteHref(siteMeta.inventoryRollupSiteName)}
                style={{ color: 'var(--accent)', fontWeight: 600 }}
              >
                {siteMeta.inventoryRollupSiteName}
              </Link>
              .
            </div>
          )}
          <EmptyState minHeight={110} title="No consumables stock recorded at this site" />
        </div>
      );
    }
    return (
      <div className="stack-xs">
        {siteMeta?.inventoryRollupSiteName && (
          <div className="text-secondary-xs">
            Consumable stock &amp; chlorine roll up to{' '}
            <Link
              href={siteHref(siteMeta.inventoryRollupSiteName)}
              style={{ color: 'var(--accent)', fontWeight: 600 }}
            >
              {siteMeta.inventoryRollupSiteName}
            </Link>
            .
          </div>
        )}
        <div className="scroll-x">
          <table className="stock-site-table">
          <thead>
            <tr>
              <th>Consumable</th>
              <th>Stock vs. Min</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {stockBalances.map((b) => {
              const threshold = Math.max(0, Number(b.item.low_stock_threshold) || 0);
              const scaleMax = Math.max(threshold * 2, b.balance, 1);
              const fillPct = b.balance <= 0 ? 0 : Math.min(100, Math.max(6, Math.round((b.balance / scaleMax) * 100)));
              const meterTone = b.status === 'ok' ? 'is-ok' : b.status === 'low' ? 'is-warn' : 'is-danger';
              return (
                <tr key={b.item.id}>
                  <td>
                    <div className="u-font-weight-700">{b.item.name}</div>
                    <div className="text-secondary-xs">
                      {CONSUMABLE_CATEGORY_LABELS[b.item.category]}
                      {b.lastMovementDate ? ` · Last ${formatShortDayDate(b.lastMovementDate)}` : ''}
                    </div>
                  </td>
                  <td>
                    <div className="stock-meter-wrap">
                      <div className="row-between u-gap-6px">
                        <span className="tabular-nums font-bold">
                          {formatInventoryQtyWithPack(b.balance, b.item)}
                        </span>
                        {threshold > 0 && (
                          <span className="tabular-nums text-muted-xs">
                            Min {formatInventoryQtyWithPack(threshold, b.item)}
                          </span>
                        )}
                      </div>
                      <div className="stock-meter-track">
                        <div className={`stock-meter-fill ${meterTone}`} style={{ width: `${fillPct}%` }} />
                      </div>
                    </div>
                  </td>
                  <td className="u-white-space-nowrap">
                    <Badge tone={STOCK_TONE[b.status]} size="sm">{STOCK_LABEL[b.status]}</Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    );
  }

  function renderMaintenanceBlock(limit?: number) {
    const slice = limit ? pmTasks.slice(0, limit) : pmTasks;
    if (slice.length === 0) {
      return <EmptyState minHeight={110} title="No PM tasks scheduled for this site" />;
    }
    return (
      <div className="stack-xs">
        {slice.map((t) => {
          const isDone = t.status === 'done';
          const isOverdue = !isDone && t.scheduled_date < today;
          const crew = t.assigned_operator_ids.map((id) => opById.get(id)?.full_name).filter(Boolean);
          return (
            <div
              key={t.id}
              className="card-pad-sm row-between-wrap"
              style={{ borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--surface)', gap: 8 }}
            >
              <div className="u-min-width-0">
                <div style={{ fontWeight: 600, fontSize: 13 }}>{t.title}</div>
                <div className="text-secondary-xs">
                  {formatShortDayDate(t.scheduled_date)}
                  {t.asset ? ` · ${t.asset}` : ''}
                  {crew.length > 0 ? ` · ${crew.join(', ')}` : ''}
                </div>
              </div>
              <Badge size="sm" tone={isDone ? 'ok' : isOverdue ? 'danger' : 'info'}>
                {isDone ? 'Done' : isOverdue ? 'Overdue' : 'Planned'}
              </Badge>
            </div>
          );
        })}
      </div>
    );
  }

  function renderPhotosBlock(limit?: number) {
    const slice = limit ? photos.slice(0, limit) : photos;
    if (slice.length === 0) {
      return <EmptyState minHeight={110} title="No active field photos for this site" />;
    }
    return (
      <div className="site-photo-grid">
        {slice.map((ph) => {
          const src = resolveActivityPhotoUrl(ph.url, ph.storagePath);
          const def = ACTIVITY_BY_ID[ph.activityType];
          return (
            <a
              key={ph.id}
              href={src}
              target="_blank"
              rel="noreferrer"
              className="card stack-xs"
              style={{ padding: 6, textDecoration: 'none', color: 'inherit' }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={`${siteName} ${def?.shortLabel ?? ph.activityType}`} className="detail-photo-thumb" />
              <div className="text-secondary-xs truncate">
                {def?.shortLabel ?? ph.activityType} · {formatShortDayDate(ph.activityDate)}
              </div>
            </a>
          );
        })}
      </div>
    );
  }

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
            <Link href="/sites" style={{ color: 'var(--accent)', fontWeight: 600 }}>
              Sites &amp; Wells
            </Link>
            {siteMeta?.siteType === 'plant' && ' / Treatment Plants'}
            {areaDef && ` / ${areaDef.code} · ${areaDef.name}`}
            {siteMeta?.parentSiteName && (
              <>
                {' / '}
                <Link href={siteHref(siteMeta.parentSiteName)} style={{ color: 'var(--accent)', fontWeight: 600 }}>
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
                className="input"
                aria-label="Switch site"
                value={siteName}
                onChange={(e) => e.target.value && router.push(siteHref(e.target.value))}
                style={{ width: 'auto', minWidth: 180 }}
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

          {/* Water Quality Trends — Turbidity & TDS with PNSDW Limits */}
          <section className="stack-sm u-grid-column-1-1" aria-label="Water Quality Trends">
            <div className="card card-pad-sm row-between-wrap u-gap-8px">
              <div>
                <strong className="u-font-size-14-5px">Water Quality Trends (Turbidity &amp; TDS)</strong>
                <div className="text-secondary-xs tabular-nums">
                  {waterQuality.isPavia
                    ? `Raw vs. Product readings · PNSDW ≤ ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU (Target ≤ ${DEFAULT_PAVIA_TARGET_TURBIDITY_NTU.toFixed(1)}) · TDS ≤ ${PNSDW_MAX_TDS_PPM} ppm`
                    : `Pump House Monitoring & Water Quality Sampling · PNSDW limits ≤ ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU · ≤ ${PNSDW_MAX_TDS_PPM} ppm`}
                </div>
              </div>
              <div className="row-xs u-gap-4px" role="group" aria-label="Water quality date window">
                {(['30d', '90d', 'all'] as const).map((r) => (
                  <ChipButton
                    key={r}
                    size="xs"
                    active={wqRange === r}
                    onClick={() => setWqRange(r)}
                  >
                    {r === '30d' ? '30d' : r === '90d' ? '90d' : 'All'}
                  </ChipButton>
                ))}
              </div>
            </div>

            {waterQuality.alerts.length > 0 && (
              <div className="stack-xs">
                {waterQuality.alerts.map((al) => (
                  <AlertBanner key={al.id} tone={al.tone}>
                    <strong>{al.title}:</strong> {al.detail}
                  </AlertBanner>
                ))}
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))',
                gap: 12,
              }}
            >
              <WaterQualityTrendChart
                title="Turbidity Trend (NTU)"
                subtitle={
                  waterQuality.isPavia
                    ? 'Raw Intake vs. Treated Product Water'
                    : `${siteName} daily turbidity readings`
                }
                unit="NTU"
                decimals={2}
                mode={waterQuality.isPavia ? 'dual' : 'single'}
                points={waterQuality.turbidityPoints}
                pnsdwLimit={PNSDW_MAX_TURBIDITY_NTU}
                pnsdwLabel={`PNSDW ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU`}
                targetLimit={waterQuality.isPavia ? DEFAULT_PAVIA_TARGET_TURBIDITY_NTU : null}
                targetLabel={
                  waterQuality.isPavia ? `Target ${DEFAULT_PAVIA_TARGET_TURBIDITY_NTU.toFixed(1)} NTU` : undefined
                }
                allowProductFocusToggle={waterQuality.isPavia}
                emptyTitle="No Turbidity readings recorded yet"
                emptyHint="Log Turbidity (NTU) via Pump House Monitoring or Water Quality Sampling."
                emptyAction={
                  <Link href="/activities" className="btn btn-xs">
                    Log Reading
                  </Link>
                }
              />
              <WaterQualityTrendChart
                title="TDS Trend (ppm)"
                subtitle={
                  waterQuality.isPavia
                    ? 'Raw Intake vs. Treated Product Water'
                    : `${siteName} daily Total Dissolved Solids`
                }
                unit="ppm"
                decimals={0}
                mode={waterQuality.isPavia ? 'dual' : 'single'}
                points={waterQuality.tdsPoints}
                pnsdwLimit={PNSDW_MAX_TDS_PPM}
                pnsdwLabel={`PNSDW ${PNSDW_MAX_TDS_PPM} ppm`}
                emptyTitle="No TDS readings recorded yet"
                emptyHint="Log TDS (ppm) via Pump House Monitoring or Water Quality Sampling."
                emptyAction={
                  <Link href="/activities" className="btn btn-xs">
                    Log Reading
                  </Link>
                }
              />
            </div>
          </section>

          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-14-5px">Recent Activity</strong>
              {activities.length > 6 && (
                <button type="button" className="btn btn-xs" onClick={() => setTab('activities')}>
                  View all ({activities.length})
                </button>
              )}
            </div>
            {renderActivitiesBlock(6)}
          </section>

          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-14-5px">Consumables &amp; Stock</strong>
              <Link href="/inventory" className="btn btn-xs">Open Inventory</Link>
            </div>
            {renderStockBlock()}
          </section>

          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-14-5px">PM Maintenance</strong>
              <Link href="/pm" className="btn btn-xs">PM Plan</Link>
            </div>
            {renderMaintenanceBlock(6)}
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
            {renderPhotosBlock(8)}
          </section>

          {gpsPoints.length > 0 && (
            <section className="card card-pad stack-sm u-grid-column-1-1">
              <div className="row-between-wrap u-gap-8px">
                <strong className="u-font-size-14-5px">Site Location Map</strong>
                <span className="text-secondary-xs tabular-nums">
                  {gpsPoints.length} logged GPS point{gpsPoints.length === 1 ? '' : 's'}
                </span>
              </div>
              <MiniLocationMap
                points={gpsPoints}
                height={190}
                title={`Map for ${siteName}`}
              />
            </section>
          )}
        </div>
      )}

      {tab === 'activities' && (
        <section className="card card-pad stack-sm">
          <strong className="u-font-size-15px">Field Activity History (Last 90 Days)</strong>
          {renderActivitiesBlock()}
        </section>
      )}

      {tab === 'stock' && (
        <div className="stack-md">
          <section className="card card-pad stack-sm">
            <div className="row-between">
              <strong className="u-font-size-15px">Current Site Stock</strong>
              <Link href="/inventory" className="btn btn-sm">Manage Stock</Link>
            </div>
            {renderStockBlock()}
          </section>

          {movements.length > 0 && (
            <section className="card card-pad stack-sm">
              <strong className="u-font-size-15px">Recent Stock Movements</strong>
              <div className="scroll-x">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Consumable</th>
                      <th>Type</th>
                      <th className="u-text-align-right">Change</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.slice(0, 25).map((m) => {
                      const it = itemById[m.item_id];
                      const pos = Number(m.quantity_delta) > 0;
                      return (
                        <tr key={m.id}>
                          <td className="tabular-nums">{formatShortDayDate(m.movement_date)}</td>
                          <td className="u-font-weight-600">{it?.name ?? 'Unknown item'}</td>
                          <td>{MOVEMENT_TYPE_LABELS[m.movement_type]}</td>
                          <td
                            className="tabular-nums font-bold"
                            style={{ textAlign: 'right', color: pos ? 'var(--ok-fg)' : 'var(--danger)' }}
                          >
                            {pos ? '+' : ''}{formatInventoryQtyWithPack(Number(m.quantity_delta), it)}
                          </td>
                          <td className="text-secondary-xs">{formatConsumableNoteDisplay(m.notes) ?? m.reference_no ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'maintenance' && (
        <section className="card card-pad stack-sm">
          <strong className="u-font-size-15px">PM Maintenance Schedule</strong>
          {renderMaintenanceBlock()}
        </section>
      )}

      {tab === 'pump-frequency' && hasPumpFrequency && <SitePumpFrequencyPanel siteName={siteName} activities={activities} />}

      {tab === 'photos' && (
        <section className="card card-pad stack-sm">
          <strong className="u-font-size-15px">Field Evidence Photos</strong>
          {renderPhotosBlock()}
        </section>
      )}
    </div>
  );
}
