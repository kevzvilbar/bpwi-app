'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/client';
import { formatShortDayDate } from '@/lib/date';
import { siteHref } from '@/lib/site-detail';
import { getErrorMessage } from '@/lib/error-utils';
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
import {
  ConsumableItemModal,
  DeleteMovementModal,
  EditMovementModal,
  StockMovementModal,
  type MovementActionKind,
} from '@/components/InventoryModals';
import InventoryLedgerTab from '@/components/InventoryLedgerTab';
import InventoryCatalogTab from '@/components/InventoryCatalogTab';
import {
  applyMovementDeltaToBalances,
  applyMovementsToBalances,
  buildInventoryCsv,
  buildInventoryLedgerOrFilter,
  computeInventorySummaries,
  computeInventorySummariesFromBalances,
  CONSUMABLE_CATEGORY_LABELS,
  formatInventoryQtyWithPack,
  INVENTORY_LEDGER_PAGE_SIZE,
  MOVEMENT_SELECT_COLUMNS,
  MOVEMENT_SELECT_COLUMNS_LEGACY,
  type ConsumableItemRow,
  type ConsumableMovementRow,
  type DbSiteBalanceRow,
  type StockStatus,
} from '@/lib/inventory';

type InventoryTab = 'sites' | 'items' | 'ledger' | 'catalog';

export interface InventoryManagerProps {
  orgId: string;
  userId: string;
  today: string;
  canManage: boolean;
  inventoryTableReady: boolean;
  initialItems: ConsumableItemRow[];
  initialBalances?: DbSiteBalanceRow[];
  initialMovements: ConsumableMovementRow[];
  initialTotalMovements?: number;
  ledgerPageSize?: number;
  savedSiteNames: string[];
  userNameById: Record<string, string>;
  initialError?: string;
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

export default function InventoryManager(p: InventoryManagerProps) {
  const [items, setItems] = useState<ConsumableItemRow[]>(p.initialItems);
  const [balances, setBalances] = useState<DbSiteBalanceRow[] | null>(p.initialBalances ?? null);
  const [movements, setMovements] = useState<ConsumableMovementRow[]>(p.initialMovements);
  const [totalMovements, setTotalMovements] = useState<number>(p.initialTotalMovements ?? p.initialMovements.length);
  const [loadingMore, setLoadingMore] = useState(false);
  const [tab, setTab] = useState<InventoryTab>('sites');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'chlorine' | 'chemical' | 'fuel' | 'other'>('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [showEmptySites, setShowEmptySites] = useState(false);
  const [ledgerSource, setLedgerSource] = useState<'all' | 'auto' | 'manual'>('all');
  const [ledgerItemId, setLedgerItemId] = useState('all');
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [bannerErr, setBannerErr] = useState(p.initialError ?? '');
  const ledgerReqIdRef = useRef(0);
  const lastFetchedFilterKeyRef = useRef('all::all::');
  const dbLedgerEnabled = balances !== null;
  const pageSize = p.ledgerPageSize ?? INVENTORY_LEDGER_PAGE_SIZE;

  const [moveModal, setMoveModal] = useState<{
    open: boolean;
    action: MovementActionKind;
    site?: string;
    itemId?: string;
  }>({ open: false, action: 'delivery' });
  const [itemModal, setItemModal] = useState<{ open: boolean; editing: ConsumableItemRow | null }>({
    open: false,
    editing: null,
  });
  const [editingMovement, setEditingMovement] = useState<ConsumableMovementRow | null>(null);
  const [deletingMovement, setDeletingMovement] = useState<ConsumableMovementRow | null>(null);

  const refreshAuthoritativeBalances = useCallback(async () => {
    if (!dbLedgerEnabled) return;
    const sb = supabaseBrowser();
    if (typeof sb.rpc !== 'function') return;
    try {
      const { data, error } = await sb.rpc('get_consumable_site_balances');
      if (!error && Array.isArray(data)) {
        setBalances(data as DbSiteBalanceRow[]);
      }
    } catch {
      /* keep optimistic local delta balance update */
    }
  }, [dbLedgerEnabled]);

  const { sites, itemSummaries, stats } = useMemo(
    () =>
      balances !== null
        ? computeInventorySummariesFromBalances({
            items,
            balances,
            savedSiteNames: p.savedSiteNames,
          })
        : computeInventorySummaries({
            items,
            movements,
            savedSiteNames: p.savedSiteNames,
          }),
    [items, balances, movements, p.savedSiteNames],
  );

  const allSiteNames = useMemo(() => sites.map((s) => s.siteName), [sites]);
  const itemById = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);

  const currentBalanceBySiteItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sites) {
      for (const b of s.balances) {
        map.set(`${s.siteKey}::${b.item.id}`, b.balance);
      }
    }
    return map;
  }, [sites]);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites
      .map((s) => {
        const balances = s.balances.filter((b) => {
          if (categoryFilter === 'chlorine' && b.item.category !== 'chlorine') return false;
          if (categoryFilter === 'chemical' && b.item.category !== 'chemical') return false;
          if (categoryFilter === 'fuel' && b.item.category !== 'fuel') return false;
          if (
            categoryFilter === 'other' &&
            (b.item.category === 'chlorine' || b.item.category === 'chemical' || b.item.category === 'fuel')
          ) {
            return false;
          }
          if (lowOnly && b.status === 'ok') return false;
          return true;
        });
        return { ...s, balances };
      })
      .filter((s) => {
        if (q && !s.siteName.toLowerCase().includes(q) && !s.balances.some((b) => b.item.name.toLowerCase().includes(q))) {
          return false;
        }
        if (lowOnly) return s.balances.length > 0;
        if (!showEmptySites && !s.hasMovements) return false;
        if (categoryFilter !== 'all') return s.balances.length > 0;
        return true;
      });
  }, [sites, search, categoryFilter, lowOnly, showEmptySites]);

  const executeMovementsQuery = useCallback(
    async (from: number, to: number, source: 'all' | 'auto' | 'manual', itemId: string, searchQuery: string) => {
      const runWithCols = (cols: typeof MOVEMENT_SELECT_COLUMNS | typeof MOVEMENT_SELECT_COLUMNS_LEGACY) => {
        let query = supabaseBrowser()
          .from('consumable_movements')
          .select(cols, { count: 'exact' });
        if (source === 'auto') {
          query = query.not('activity_id', 'is', null);
        } else if (source === 'manual') {
          query = query.is('activity_id', null);
        }
        if (itemId !== 'all') {
          query = query.eq('item_id', itemId);
        }
        const token = searchQuery.trim().toLowerCase();
        if (token) {
          const matchingItemIds = items
            .filter((it) => it.name.toLowerCase().includes(token))
            .map((it) => it.id);
          const orFilter = buildInventoryLedgerOrFilter(searchQuery, matchingItemIds);
          if (orFilter) {
            query = query.or(orFilter);
          }
        }
        return query
          .order('movement_date', { ascending: false })
          .order('created_at', { ascending: false })
          .range(from, to);
      };

      const res = await runWithCols(MOVEMENT_SELECT_COLUMNS);
      if (res.error && /transfer_group_id|42703/i.test(`${res.error.code ?? ''} ${res.error.message ?? ''}`)) {
        return runWithCols(MOVEMENT_SELECT_COLUMNS_LEGACY);
      }
      return res;
    },
    [items],
  );

  const ledgerFilterKey = `${ledgerSource}::${ledgerItemId}::${search.trim()}`;

  useEffect(() => {
    if (!dbLedgerEnabled || tab !== 'ledger') return;
    if (lastFetchedFilterKeyRef.current === ledgerFilterKey) return;

    const trimmedSearch = search.trim();
    const delayMs = trimmedSearch ? 180 : 0;
    const reqId = ++ledgerReqIdRef.current;

    const timer = setTimeout(async () => {
      setLoadingLedger(true);
      setBannerErr('');
      try {
        const { data, error, count } = await executeMovementsQuery(
          0,
          pageSize - 1,
          ledgerSource,
          ledgerItemId,
          search,
        );
        if (reqId !== ledgerReqIdRef.current) return;
        if (error) {
          setBannerErr(error.message);
          return;
        }
        lastFetchedFilterKeyRef.current = ledgerFilterKey;
        const rows = (data ?? []) as unknown as ConsumableMovementRow[];
        setMovements(rows);
        setTotalMovements(typeof count === 'number' ? count : rows.length);
      } catch (ex: unknown) {
        if (reqId !== ledgerReqIdRef.current) return;
        setBannerErr(getErrorMessage(ex, 'Failed to filter movements'));
      } finally {
        if (reqId === ledgerReqIdRef.current) setLoadingLedger(false);
      }
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [dbLedgerEnabled, tab, ledgerFilterKey, ledgerSource, ledgerItemId, search, pageSize, executeMovementsQuery]);

  const filteredLedger = useMemo(() => {
    if (dbLedgerEnabled && lastFetchedFilterKeyRef.current === ledgerFilterKey) {
      return movements;
    }
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      const it = itemById.get(m.item_id);
      const isAuto =
        Boolean(m.activity_id) ||
        m.movement_type === 'activity_usage' ||
        m.movement_type === 'activity_delivery';
      if (ledgerSource === 'auto' && !isAuto) return false;
      if (ledgerSource === 'manual' && isAuto) return false;
      if (ledgerItemId !== 'all' && m.item_id !== ledgerItemId) return false;
      if (q) {
        const matchSite = m.site_name.toLowerCase().includes(q);
        const matchItem = (it?.name ?? '').toLowerCase().includes(q);
        const matchRef = (m.reference_no ?? '').toLowerCase().includes(q);
        const matchNote = (m.notes ?? '').toLowerCase().includes(q);
        if (!matchSite && !matchItem && !matchRef && !matchNote) return false;
      }
      return true;
    });
  }, [dbLedgerEnabled, ledgerFilterKey, movements, itemById, ledgerSource, ledgerItemId, search]);

  async function toggleItemActive(item: ConsumableItemRow) {
    if (!p.canManage) return;
    setBannerErr('');
    try {
      const { data, error } = await supabaseBrowser()
        .from('consumable_items')
        .update({ is_active: !item.is_active, updated_at: new Date().toISOString() })
        .eq('id', item.id)
        .select('id, organization_id, code, name, category, unit, low_stock_threshold, unit_cost, is_active, sort_order, created_at, updated_at')
        .single();
      if (error) { setBannerErr(error.message); return; }
      const updated = data as ConsumableItemRow;
      setItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    } catch (ex: unknown) {
      setBannerErr(getErrorMessage(ex, 'Failed to update consumable'));
    }
  }

  async function loadMoreMovements() {
    if (loadingMore) return;
    setLoadingMore(true);
    setBannerErr('');
    const reqId = ++ledgerReqIdRef.current;
    try {
      const from = movements.length;
      const to = from + pageSize - 1;
      const { data, error, count } = await executeMovementsQuery(
        from,
        to,
        dbLedgerEnabled ? ledgerSource : 'all',
        dbLedgerEnabled ? ledgerItemId : 'all',
        dbLedgerEnabled ? search : '',
      );
      if (reqId !== ledgerReqIdRef.current) return;
      if (error) {
        setBannerErr(error.message);
        return;
      }
      const rows = (data ?? []) as unknown as ConsumableMovementRow[];
      setMovements((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const fresh = rows.filter((r) => !seen.has(r.id));
        return [...prev, ...fresh];
      });
      if (typeof count === 'number') setTotalMovements(count);
    } catch (ex: unknown) {
      if (reqId !== ledgerReqIdRef.current) return;
      setBannerErr(getErrorMessage(ex, 'Failed to load more movements'));
    } finally {
      if (reqId === ledgerReqIdRef.current) setLoadingMore(false);
    }
  }

  function exportCsv() {
    const csv = buildInventoryCsv(filteredSites);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `bpwi-consumables-inventory-${p.today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="card-pad w-full" style={{ maxWidth: 1280, margin: '0 auto' }}>
      <PageHeader
        title="Consumables Inventory"
        subtitle="Stock per well & pump site · Auto-synced from Chlorine, PAC/Polymer, Bag Filter, and Fuel logs"
        actions={
          <>
            <button type="button" className="btn" onClick={exportCsv} disabled={filteredSites.length === 0}>
              Export CSV
            </button>
            {p.canManage && p.inventoryTableReady && (
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setItemModal({ open: true, editing: null })}
                >
                  + Add Consumable
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setMoveModal({ open: true, action: 'delivery' })}
                >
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

      {bannerErr && (
        <AlertBanner tone="danger" onDismiss={() => setBannerErr('')} className="mb-12">
          {bannerErr}
        </AlertBanner>
      )}

      <StatStrip
        ariaLabel="Inventory summary"
        className="mb-12"
        items={[
          {
            label: 'Needs restock',
            value: stats.activeItems === 0 ? '—' : `${stats.restockSiteCount} ${stats.restockSiteCount === 1 ? 'site' : 'sites'}`,
            detail: stats.activeItems === 0 ? 'No stock data yet' : stats.restockSiteCount === 0 ? 'All sufficient' : `${stats.lowCount} low · ${stats.outCount} out`,
            tone: stats.restockSiteCount > 0 ? (stats.outCount > 0 ? 'danger' : 'warn') : stats.activeItems > 0 ? 'ok' : 'default',
            title: 'Sites with at least one low or out-of-stock item. The low and out counts are item balances across those sites.',
          },
          {
            label: 'Sites with stock',
            value: `${stats.sitesWithStock} / ${stats.totalSites}`,
            detail: 'wells & pump stations',
          },
          {
            label: 'Active consumables',
            value: stats.activeItems,
            detail: 'chlorine, fuel & custom',
          },
          ...(stats.discrepancyCount > 0
            ? [{
                label: 'Discrepancies',
                value: stats.discrepancyCount,
                detail: 'negative balance',
                tone: 'danger' as const,
                title: 'Balances below zero. Counted separately from restock because they are data problems, not stock levels.',
              }]
            : []),
        ]}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div className="mobile-scroll-tabs" style={{ maxWidth: '100%' }}>
          <SegmentedTabs
            ariaLabel="Inventory views"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'sites', label: `Stock by Site (${filteredSites.length})` },
              { id: 'items', label: `By Consumable (${itemSummaries.length})` },
              { id: 'ledger', label: `Movement Ledger (${!dbLedgerEnabled && (search.trim() || ledgerSource !== 'all' || ledgerItemId !== 'all') ? filteredLedger.length : totalMovements})` },
              { id: 'catalog', label: `Catalog (${items.length})` },
            ]}
          />
        </div>
        {(tab === 'sites' || tab === 'ledger') && (
          <input
            type="search"
            className="input"
            aria-label="Search site or consumable"
            placeholder="Search site or item…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: '1 1 200px', maxWidth: 300, minWidth: 0 }}
          />
        )}
      </div>

      {tab === 'sites' && (
        <>
          <Toolbar>
            <div className="mobile-scroll-tabs" style={{ maxWidth: '100%' }}>
            <SegmentedTabs
              ariaLabel="Filter category"
              size="sm"
              value={categoryFilter}
              onChange={setCategoryFilter}
              items={[
                { id: 'all', label: 'All Items' },
                { id: 'chlorine', label: 'Chlorine' },
                { id: 'chemical', label: 'Chemicals' },
                { id: 'fuel', label: 'Fuel' },
                { id: 'other', label: 'Other' },
              ]}
            />
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
              Low / Out only
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={showEmptySites} onChange={(e) => setShowEmptySites(e.target.checked)} />
              Show sites without stock yet ({sites.length - stats.sitesWithStock})
            </label>
          </Toolbar>

          {filteredSites.length === 0 ? (
            <EmptyState
              title="No site stock records yet"
              description={
                p.canManage
                  ? 'Record opening stock or a delivery for a well/pump site, or stock will update automatically as operators submit Chlorine Refill and Fuel logs.'
                  : 'Stock balances appear here once opening stock, deliveries, or chlorine/fuel field logs are recorded.'
              }
              action={
                p.canManage && p.inventoryTableReady ? (
                  <button type="button" className="btn btn-primary" onClick={() => setMoveModal({ open: true, action: 'opening_stock' })}>
                    + Set Opening Stock
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 520px), 1fr))', gap: 12 }}>
              {filteredSites.map((site) => (
                <section key={site.siteKey} className="card" style={{ padding: 14, display: 'grid', gap: 10, alignContent: 'start' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Link
                      href={siteHref(site.siteName)}
                      className="touch-link"
                      style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', textDecoration: 'none' }}
                    >
                      {site.siteName}
                    </Link>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {site.discrepancyCount > 0 && <Badge tone="danger" size="sm">{site.discrepancyCount} Discrepancy</Badge>}
                      {site.outCount > 0 && <Badge tone="danger" size="sm">{site.outCount} Out</Badge>}
                      {site.lowCount > 0 && <Badge tone="warn" size="sm">{site.lowCount} Low</Badge>}
                      {site.balances.length === 0 && <Badge tone="neutral" size="sm">No stock</Badge>}
                    </div>
                  </div>

                  {site.balances.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      No consumables recorded at this site yet.
                      {p.canManage && (
                        <div style={{ marginTop: 8 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setMoveModal({ open: true, action: 'opening_stock', site: site.siteName })}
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
                            {p.canManage && <th style={{ textAlign: 'right' }}>Actions</th>}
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
                                  <div style={{ fontWeight: 700, color: 'var(--text)' }}>{b.item.name}</div>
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
                                    <div className="row-between" style={{ gap: 6 }}>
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
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  <Badge tone={STATUS_TONE[b.status]} size="sm">{STATUS_LABEL[b.status]}</Badge>
                                </td>
                                {p.canManage && (
                                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                      {b.status === 'discrepancy' && (
                                        <button
                                          type="button"
                                          className="btn btn-xs btn-primary"
                                          onClick={() =>
                                            setMoveModal({
                                              open: true,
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
                                              setMoveModal({
                                                open: true,
                                                action: 'delivery',
                                                site: site.siteName,
                                                itemId: b.item.id,
                                              }),
                                          },
                                          {
                                            id: 'adjustment',
                                            label: b.status === 'discrepancy' ? 'Reconcile Count' : 'Count',
                                            onSelect: () =>
                                              setMoveModal({
                                                open: true,
                                                action: 'adjustment',
                                                site: site.siteName,
                                                itemId: b.item.id,
                                              }),
                                          },
                                          {
                                            id: 'manual_usage',
                                            label: 'Use',
                                            onSelect: () =>
                                              setMoveModal({
                                                open: true,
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
      )}

      {tab === 'items' && (
        <div style={{ display: 'grid', gap: 10 }}>
          {itemSummaries.map((sum) => (
            <section key={sum.item.id} className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 15 }}>{sum.item.name}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {CONSUMABLE_CATEGORY_LABELS[sum.item.category]} · Alert below {formatInventoryQtyWithPack(sum.item.low_stock_threshold, sum.item)} per site
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>Total Across All Sites</div>
                  <strong className="tabular-nums" style={{ fontSize: 18 }}>{formatInventoryQtyWithPack(sum.totalBalance, sum.item)}</strong>
                </div>
              </div>
              {sum.siteBalances.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>No site balances recorded yet.</div>
              ) : (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
      )}

      {tab === 'ledger' && (
        <InventoryLedgerTab
          items={items}
          itemById={itemById}
          filteredLedger={filteredLedger}
          movementsCount={movements.length}
          totalMovements={totalMovements}
          loadingLedger={loadingLedger}
          loadingMore={loadingMore}
          ledgerSource={ledgerSource}
          ledgerItemId={ledgerItemId}
          userNameById={p.userNameById}
          canManage={p.canManage}
          onChangeLedgerSource={setLedgerSource}
          onChangeLedgerItemId={setLedgerItemId}
          onEditMovement={(m) => setEditingMovement(m)}
          onDeleteMovement={(m) => setDeletingMovement(m)}
          onLoadMore={() => void loadMoreMovements()}
        />
      )}

      {tab === 'catalog' && (
        <InventoryCatalogTab
          items={items}
          canManage={p.canManage}
          onEditItem={(it) => setItemModal({ open: true, editing: it })}
          onToggleItemActive={(it) => void toggleItemActive(it)}
        />
      )}

      <StockMovementModal
        open={moveModal.open}
        orgId={p.orgId}
        userId={p.userId}
        today={p.today}
        items={items}
        siteNames={allSiteNames}
        currentBalanceBySiteItem={currentBalanceBySiteItem}
        initialAction={moveModal.action}
        initialSite={moveModal.site}
        initialItemId={moveModal.itemId}
        onClose={() => setMoveModal((prev) => ({ ...prev, open: false }))}
        onSaved={(inserted) => {
          setBalances((prev) => (prev !== null ? applyMovementsToBalances(prev, inserted) : null));
          const q = search.trim().toLowerCase();
          const matching = inserted.filter((m) => {
            if (ledgerSource === 'auto') return false;
            if (ledgerItemId !== 'all' && m.item_id !== ledgerItemId) return false;
            if (!q) return true;
            const it = itemById.get(m.item_id);
            return (
              m.site_name.toLowerCase().includes(q) ||
              (it?.name ?? '').toLowerCase().includes(q) ||
              (m.reference_no ?? '').toLowerCase().includes(q) ||
              (m.notes ?? '').toLowerCase().includes(q)
            );
          });
          if (matching.length > 0) {
            setMovements((prev) => [...matching, ...prev]);
            setTotalMovements((prev) => prev + matching.length);
          }
          if (dbLedgerEnabled && ledgerFilterKey !== lastFetchedFilterKeyRef.current) {
            lastFetchedFilterKeyRef.current = '';
          }
        }}
      />

      <ConsumableItemModal
        open={itemModal.open}
        orgId={p.orgId}
        editing={itemModal.editing}
        onClose={() => setItemModal({ open: false, editing: null })}
        onSaved={(saved, isEdit) => {
          setItems((prev) =>
            isEdit
              ? prev.map((x) => (x.id === saved.id ? saved : x))
              : [...prev, saved].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
          );
        }}
      />

      <EditMovementModal
        open={Boolean(editingMovement)}
        movement={editingMovement}
        items={items}
        siteNames={allSiteNames}
        onClose={() => setEditingMovement(null)}
        onSaved={(previous, updated) => {
          setBalances((prev) => (prev !== null ? applyMovementDeltaToBalances(prev, [previous], [updated]) : null));
          setMovements((prev) =>
            prev
              .map((x) => (x.id === updated.id ? updated : x))
              .sort((a, b) => b.movement_date.localeCompare(a.movement_date) || b.created_at.localeCompare(a.created_at)),
          );
          if (dbLedgerEnabled && ledgerFilterKey !== lastFetchedFilterKeyRef.current) {
            lastFetchedFilterKeyRef.current = '';
          }
          void refreshAuthoritativeBalances();
        }}
      />

      <DeleteMovementModal
        open={Boolean(deletingMovement)}
        movement={deletingMovement}
        item={deletingMovement ? itemById.get(deletingMovement.item_id) : undefined}
        onClose={() => setDeletingMovement(null)}
        onDeleted={(deletedRows) => {
          const deletedIds = new Set(deletedRows.map((r) => r.id));
          setBalances((prev) => (prev !== null ? applyMovementDeltaToBalances(prev, deletedRows, []) : null));
          setMovements((prev) => prev.filter((x) => !deletedIds.has(x.id)));
          setTotalMovements((prev) => Math.max(0, prev - deletedRows.length));
          if (dbLedgerEnabled && ledgerFilterKey !== lastFetchedFilterKeyRef.current) {
            lastFetchedFilterKeyRef.current = '';
          }
          void refreshAuthoritativeBalances();
        }}
      />
    </div>
  );
}
