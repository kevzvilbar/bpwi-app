'use client';

import Link from 'next/link';
import { formatShortDayDate } from '@/lib/date';
import { siteHref } from '@/lib/site-detail';
import {
  AlertBanner,
  Badge,
  DropdownMenu,
  EmptyState,
  PageHeader,
  SegmentedTabs,
  StatStrip,
  Toolbar,
  type BadgeTone,
} from '@/components/ui';
import type { MovementActionKind } from '@/components/InventoryModals';
import {
  CONSUMABLE_CATEGORY_LABELS,
  formatInventoryQtyWithPack,
  type InventoryStats,
  type ItemOrgSummary,
  type SiteInventorySummary,
  type StockStatus,
} from '@/lib/inventory';

export function InventoryHeaderAndStats(p: {
  canManage: boolean;
  inventoryTableReady: boolean;
  bannerErr: string;
  onDismissBannerErr: () => void;
  filteredSitesCount: number;
  stats: InventoryStats;
  onExportCsv: () => void;
  onAddConsumable: () => void;
  onRecordStock: () => void;
}) {
  return (
    <>
      <PageHeader
        title="Consumables Inventory"
        subtitle="Stock per well & pump site · Auto-synced from Chlorine, PAC/Polymer, Bag Filter, and Fuel logs"
        actions={
          <>
            <button type="button" className="btn" onClick={p.onExportCsv} disabled={p.filteredSitesCount === 0}>
              Export CSV
            </button>
            {p.canManage && p.inventoryTableReady && (
              <>
                <button type="button" className="btn" onClick={p.onAddConsumable}>
                  + Add Consumable
                </button>
                <button type="button" className="btn btn-primary" onClick={p.onRecordStock}>
                  + Record Stock
                </button>
              </>
            )}
          </>
        }
      />

      {!p.inventoryTableReady && (
        <AlertBanner tone="warn" className="mb-12">
          <strong>Setup needed:</strong> Run Supabase migration{' '}
          <code>039_consumables_inventory.sql</code> to create per-site consumables tables and enable automatic log syncing.
        </AlertBanner>
      )}

      {p.bannerErr && (
        <AlertBanner tone="danger" onDismiss={p.onDismissBannerErr} className="mb-12">
          {p.bannerErr}
        </AlertBanner>
      )}

      <StatStrip
        ariaLabel="Inventory summary"
        className="mb-12"
        items={[
          {
            label: 'Needs restock',
            value: p.stats.activeItems === 0 ? '—' : `${p.stats.restockSiteCount} ${p.stats.restockSiteCount === 1 ? 'site' : 'sites'}`,
            detail: p.stats.activeItems === 0 ? 'No stock data yet' : p.stats.restockSiteCount === 0 ? 'All sufficient' : `${p.stats.lowCount} low · ${p.stats.outCount} out`,
            tone: p.stats.restockSiteCount > 0 ? (p.stats.outCount > 0 ? 'danger' : 'warn') : p.stats.activeItems > 0 ? 'ok' : 'default',
            title: 'Sites with at least one low or out-of-stock item. The low and out counts are item balances across those sites.',
          },
          {
            label: 'Sites with stock',
            value: `${p.stats.sitesWithStock} / ${p.stats.totalSites}`,
            detail: 'wells & pump stations',
          },
          {
            label: 'Active consumables',
            value: p.stats.activeItems,
            detail: 'chlorine, fuel & custom',
          },
          ...(p.stats.discrepancyCount > 0
            ? [{
                label: 'Discrepancies',
                value: p.stats.discrepancyCount,
                detail: 'negative balance',
                tone: 'danger' as const,
                title: 'Balances below zero. Counted separately from restock because they are data problems, not stock levels.',
              }]
            : []),
        ]}
      />
    </>
  );
}

const STATUS_TONE: Record<StockStatus, BadgeTone> = {
  ok: 'ok',
  low: 'warn',
  out: 'danger',
  discrepancy: 'danger',
};

const STATUS_LABEL: Record<StockStatus, string> = {
  ok: 'OK',
  low: 'Low',
  out: 'Out',
  discrepancy: 'Discrepancy',
};

export interface InventorySitesTabProps {
  canManage: boolean;
  inventoryTableReady: boolean;
  categoryFilter: 'all' | 'chlorine' | 'chemical' | 'fuel' | 'other';
  onChangeCategoryFilter: (val: 'all' | 'chlorine' | 'chemical' | 'fuel' | 'other') => void;
  lowOnly: boolean;
  onChangeLowOnly: (val: boolean) => void;
  showEmptySites: boolean;
  onChangeShowEmptySites: (val: boolean) => void;
  emptySiteCount: number;
  filteredSites: SiteInventorySummary[];
  onOpenMoveModal: (opts: { action: MovementActionKind; site?: string; itemId?: string }) => void;
}

export function InventorySitesTab(p: InventorySitesTabProps) {
  return (
    <>
      <Toolbar>
        <div className="mobile-scroll-tabs u-max-width-100">
          <SegmentedTabs
            ariaLabel="Filter category"
            size="sm"
            value={p.categoryFilter}
            onChange={p.onChangeCategoryFilter}
            items={[
              { id: 'all', label: 'All Items' },
              { id: 'chlorine', label: 'Chlorine' },
              { id: 'chemical', label: 'Chemicals' },
              { id: 'fuel', label: 'Fuel' },
              { id: 'other', label: 'Other' },
            ]}
          />
        </div>
        <label className="u-ab9e856">
          <input type="checkbox" checked={p.lowOnly} onChange={(e) => p.onChangeLowOnly(e.target.checked)} />
          Low / Out only
        </label>
        <label className="u-ab9e856">
          <input type="checkbox" checked={p.showEmptySites} onChange={(e) => p.onChangeShowEmptySites(e.target.checked)} />
          Show sites without stock yet ({p.emptySiteCount})
        </label>
      </Toolbar>

      {p.filteredSites.length === 0 ? (
        <EmptyState
          title="No site stock records yet"
          description={
            p.canManage
              ? 'Record opening stock or a delivery for a well/pump site, or stock will update automatically as operators submit Chlorine Refill and Fuel logs.'
              : 'Stock balances appear here once opening stock, deliveries, or chlorine/fuel field logs are recorded.'
          }
          action={
            p.canManage && p.inventoryTableReady ? (
              <button type="button" className="btn btn-primary" onClick={() => p.onOpenMoveModal({ action: 'opening_stock' })}>
                + Set Opening Stock
              </button>
            ) : undefined
          }
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 520px), 1fr))', gap: 12 }}>
          {p.filteredSites.map((site) => (
            <section key={site.siteKey} className="card" style={{ padding: 14, display: 'grid', gap: 10, alignContent: 'start' }}>
              <div className="u-f1fe4eb">
                <Link
                  href={siteHref(site.siteName)}
                  className="touch-link"
                  style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', textDecoration: 'none' }}
                >
                  {site.siteName}
                </Link>
                <div className="u-5e254db">
                  {site.discrepancyCount > 0 && <Badge tone="danger" size="sm">{site.discrepancyCount} Discrepancy</Badge>}
                  {site.outCount > 0 && <Badge tone="danger" size="sm">{site.outCount} Out</Badge>}
                  {site.lowCount > 0 && <Badge tone="warn" size="sm">{site.lowCount} Low</Badge>}
                  {site.balances.length === 0 && <Badge tone="neutral" size="sm">No stock</Badge>}
                </div>
              </div>

              {site.balances.length === 0 ? (
                <div className="u-29c6331">
                  No consumables recorded at this site yet.
                  {p.canManage && (
                    <div style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => p.onOpenMoveModal({ action: 'opening_stock', site: site.siteName })}
                      >
                        + Add Opening Stock
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="scroll-x">
                  <table className="stock-site-table">
                    <thead>
                      <tr>
                        <th>Consumable</th>
                        <th>Stock vs. Min</th>
                        <th>Status</th>
                        {p.canManage && <th className="u-text-align-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {site.balances.map((b) => {
                        const threshold = Math.max(0, Number(b.item.low_stock_threshold) || 0);
                        const scaleMax = Math.max(threshold * 2, b.balance, 1);
                        const fillPct = b.balance <= 0 ? 0 : Math.min(100, Math.max(6, Math.round((b.balance / scaleMax) * 100)));
                        const meterTone =
                          b.status === 'ok' ? 'is-ok' : b.status === 'low' ? 'is-warn' : 'is-danger';

                        return (
                          <tr key={b.item.id}>
                            <td>
                              <div className="u-color-var-text-font-weight-700">{b.item.name}</div>
                              <div className="text-secondary-xs">
                                {CONSUMABLE_CATEGORY_LABELS[b.item.category]}
                                {b.lastMovementDate && (
                                  <span title={b.lastMovementDate}> · Last {formatShortDayDate(b.lastMovementDate)}</span>
                                )}
                              </div>
                              {b.status === 'discrepancy' && (
                                <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600, marginTop: 2 }}>
                                  Negative balance — missing delivery or unlogged transfer. Reconcile physical count.
                                </div>
                              )}
                            </td>
                            <td>
                              <div className="stock-meter-wrap">
                                <div className="row-between u-gap-6px">
                                  <span
                                    className="tabular-nums font-bold"
                                    style={{ color: b.status === 'discrepancy' ? 'var(--danger)' : 'var(--text)' }}
                                  >
                                    {formatInventoryQtyWithPack(b.balance, b.item)}
                                  </span>
                                  {threshold > 0 && (
                                    <span className="tabular-nums text-muted-xs">
                                      Min {formatInventoryQtyWithPack(threshold, b.item)}
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="stock-meter-track"
                                  role="progressbar"
                                  aria-label={`${b.item.name} stock vs minimum`}
                                  aria-valuemin={0}
                                  aria-valuemax={scaleMax}
                                  aria-valuenow={Math.max(0, b.balance)}
                                >
                                  <div className={`stock-meter-fill ${meterTone}`} style={{ width: `${fillPct}%` }} />
                                </div>
                              </div>
                            </td>
                            <td className="u-white-space-nowrap">
                              <Badge tone={STATUS_TONE[b.status]} size="sm">{STATUS_LABEL[b.status]}</Badge>
                            </td>
                            {p.canManage && (
                              <td className="u-7783fdb">
                                <div className="u-3c242b2">
                                  {b.status === 'discrepancy' && (
                                    <button
                                      type="button"
                                      className="btn btn-xs btn-primary"
                                      onClick={() =>
                                        p.onOpenMoveModal({
                                          action: 'adjustment',
                                          site: site.siteName,
                                          itemId: b.item.id,
                                        })
                                      }
                                    >
                                      Reconcile Count
                                    </button>
                                  )}
                                  <DropdownMenu
                                    size="xs"
                                    label="⋯"
                                    ariaLabel={`Actions for ${b.item.name} at ${site.siteName}`}
                                    align="right"
                                    items={[
                                      {
                                        id: 'delivery',
                                        label: 'Deliver',
                                        onSelect: () =>
                                          p.onOpenMoveModal({
                                            action: 'delivery',
                                            site: site.siteName,
                                            itemId: b.item.id,
                                          }),
                                      },
                                      {
                                        id: 'adjustment',
                                        label: b.status === 'discrepancy' ? 'Reconcile Count' : 'Count',
                                        onSelect: () =>
                                          p.onOpenMoveModal({
                                            action: 'adjustment',
                                            site: site.siteName,
                                            itemId: b.item.id,
                                          }),
                                      },
                                      {
                                        id: 'manual_usage',
                                        label: 'Use',
                                        onSelect: () =>
                                          p.onOpenMoveModal({
                                            action: 'manual_usage',
                                            site: site.siteName,
                                            itemId: b.item.id,
                                          }),
                                      },
                                    ]}
                                  />
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export function InventoryItemsTab(p: { itemSummaries: ItemOrgSummary[] }) {
  return (
    <div className="u-display-grid-gap-10px">
      {p.itemSummaries.map((sum) => (
        <section key={sum.item.id} className="card u-c4ef156">
          <div className="u-5ff2624">
            <div>
              <strong className="u-font-size-15px">{sum.item.name}</strong>
              <div className="u-567f4b5">
                {CONSUMABLE_CATEGORY_LABELS[sum.item.category]} · Alert below {formatInventoryQtyWithPack(sum.item.low_stock_threshold, sum.item)} per site
              </div>
            </div>
            <div className="u-text-align-right">
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>Total Across All Sites</div>
              <strong className="tabular-nums" style={{ fontSize: 18 }}>{formatInventoryQtyWithPack(sum.totalBalance, sum.item)}</strong>
            </div>
          </div>
          {sum.siteBalances.length === 0 ? (
            <div className="u-567f4b5">No site balances recorded yet.</div>
          ) : (
            <div className="u-2075ffb">
              {sum.siteBalances.map((sb) => (
                <Badge key={sb.siteName} tone={STATUS_TONE[sb.status]} size="sm">
                  {sb.siteName}: {formatInventoryQtyWithPack(sb.balance, sum.item)}
                </Badge>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
