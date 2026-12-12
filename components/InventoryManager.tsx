'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import { SegmentedTabs } from '@/components/ui';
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
  InventoryHeaderAndStats,
  InventoryItemsTab,
  InventorySitesTab,
} from '@/components/inventory/InventorySitesAndItemsTabs';
import {
  applyMovementDeltaToBalances,
  applyMovementsToBalances,
  buildInventoryCsv,
  computeInventorySummaries,
  computeInventorySummariesFromBalances,
  INVENTORY_LEDGER_PAGE_SIZE,
  type ConsumableItemRow,
  type ConsumableMovementRow,
  type DbSiteBalanceRow,
} from '@/lib/inventory';
import {
  fetchConsumableMovementsPage,
  fetchConsumableSiteBalancesRpc,
  setConsumableItemActive,
} from '@/lib/inventory-api';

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
    const data = await fetchConsumableSiteBalancesRpc(supabaseBrowser);
    if (data) setBalances(data);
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
    async (from: number, to: number, source: 'all' | 'auto' | 'manual', itemId: string, searchQuery: string) =>
      fetchConsumableMovementsPage(supabaseBrowser, {
        from,
        to,
        source,
        itemId,
        searchQuery,
        items,
      }),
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
        const { rows, error, count } = await executeMovementsQuery(
          0,
          pageSize - 1,
          ledgerSource,
          ledgerItemId,
          search,
        );
        if (reqId !== ledgerReqIdRef.current) return;
        if (error) {
          setBannerErr(error);
          return;
        }
        lastFetchedFilterKeyRef.current = ledgerFilterKey;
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
    const { data, error } = await setConsumableItemActive(supabaseBrowser, item.id, !item.is_active);
    if (error || !data) {
      setBannerErr(error ?? 'Failed to update consumable');
      return;
    }
    setItems((prev) => prev.map((x) => (x.id === data.id ? data : x)));
  }

  async function loadMoreMovements() {
    if (loadingMore) return;
    setLoadingMore(true);
    setBannerErr('');
    const reqId = ++ledgerReqIdRef.current;
    try {
      const from = movements.length;
      const to = from + pageSize - 1;
      const { rows, error, count } = await executeMovementsQuery(
        from,
        to,
        dbLedgerEnabled ? ledgerSource : 'all',
        dbLedgerEnabled ? ledgerItemId : 'all',
        dbLedgerEnabled ? search : '',
      );
      if (reqId !== ledgerReqIdRef.current) return;
      if (error) {
        setBannerErr(error);
        return;
      }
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
    <div className="card-pad w-full u-margin-0-auto-max-width-1280px">
      <InventoryHeaderAndStats
        canManage={p.canManage}
        inventoryTableReady={p.inventoryTableReady}
        bannerErr={bannerErr}
        onDismissBannerErr={() => setBannerErr('')}
        filteredSitesCount={filteredSites.length}
        stats={stats}
        onExportCsv={exportCsv}
        onAddConsumable={() => setItemModal({ open: true, editing: null })}
        onRecordStock={() => setMoveModal({ open: true, action: 'delivery' })}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div className="mobile-scroll-tabs u-max-width-100">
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
            className="input u-7527bef"
            aria-label="Search site or consumable"
            placeholder="Search site or item…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </div>

      {tab === 'sites' && (
        <InventorySitesTab
          canManage={p.canManage}
          inventoryTableReady={p.inventoryTableReady}
          categoryFilter={categoryFilter}
          onChangeCategoryFilter={setCategoryFilter}
          lowOnly={lowOnly}
          onChangeLowOnly={setLowOnly}
          showEmptySites={showEmptySites}
          onChangeShowEmptySites={setShowEmptySites}
          emptySiteCount={sites.length - stats.sitesWithStock}
          filteredSites={filteredSites}
          onOpenMoveModal={(opts) => setMoveModal({ open: true, ...opts })}
        />
      )}

      {tab === 'items' && <InventoryItemsTab itemSummaries={itemSummaries} />}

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
