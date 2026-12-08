/**
 * Pure per-site consumables inventory types, balance aggregation, CSV export, and validation.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

import { csvEscape } from './csv.ts';

export type ConsumableCategory = 'chlorine' | 'fuel' | 'chemical' | 'lubricant' | 'supplies' | 'other';

export type ConsumableMovementType =
  | 'opening_stock'
  | 'delivery'
  | 'manual_usage'
  | 'adjustment'
  | 'transfer_in'
  | 'transfer_out'
  | 'activity_usage'
  | 'activity_delivery';

export interface ConsumableItemRow {
  id: string;
  organization_id: string;
  code: string | null;
  name: string;
  category: ConsumableCategory;
  unit: string;
  low_stock_threshold: number;
  unit_cost?: number;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface ConsumableMovementRow {
  id: string;
  organization_id: string;
  item_id: string;
  site_name: string;
  movement_type: ConsumableMovementType;
  quantity_delta: number;
  movement_date: string;
  activity_id: string | null;
  transfer_group_id?: string | null;
  reference_no: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export const INVENTORY_LEDGER_PAGE_SIZE = 50;

export const MOVEMENT_SELECT_COLUMNS =
  'id, organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, activity_id, transfer_group_id, reference_no, notes, created_by, created_at' as const;

export const MOVEMENT_SELECT_COLUMNS_LEGACY =
  'id, organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, activity_id, reference_no, notes, created_by, created_at' as const;

export const AUTO_MOVEMENT_TYPES = ['activity_usage', 'activity_delivery'] as const;

export function isAutoSyncedMovement(
  m: Pick<ConsumableMovementRow, 'activity_id' | 'movement_type'>,
): boolean {
  return Boolean(m.activity_id) || m.movement_type === 'activity_usage' || m.movement_type === 'activity_delivery';
}

export function isPairedManualTransfer(
  m: Pick<ConsumableMovementRow, 'activity_id' | 'movement_type' | 'transfer_group_id'>,
): boolean {
  return !isAutoSyncedMovement(m) && (m.movement_type === 'transfer_out' || m.movement_type === 'transfer_in');
}

export function isEditableManualMovement(
  m: Pick<ConsumableMovementRow, 'activity_id' | 'movement_type'>,
): boolean {
  return !isAutoSyncedMovement(m) && m.movement_type !== 'transfer_out' && m.movement_type !== 'transfer_in';
}

export function appendCorrectionNote(
  notes: string | null | undefined,
  reason: string | null | undefined,
): string | null {
  const cleanNotes = (notes ?? '').trim();
  const cleanReason = (reason ?? '').trim();
  if (!cleanReason) return cleanNotes || null;
  if (!cleanNotes) return `[Correction: ${cleanReason}]`;
  return `${cleanNotes} [Correction: ${cleanReason}]`;
}

export function sanitizePostgrestSearchToken(raw: string): string {
  return raw
    .replace(/[,()\\*%'"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildInventoryLedgerOrFilter(
  search: string,
  matchingItemIds: readonly string[],
): string | null {
  const token = sanitizePostgrestSearchToken(search);
  if (!token) return null;
  const safeIds = matchingItemIds
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-zA-Z_-]+$/.test(id));
  const clauses = [
    `site_name.ilike.*${token}*`,
    `reference_no.ilike.*${token}*`,
    `notes.ilike.*${token}*`,
  ];
  if (safeIds.length > 0) {
    clauses.push(`item_id.in.(${safeIds.join(',')})`);
  }
  return clauses.join(',');
}

export interface DbSiteBalanceRow {
  site_key: string;
  site_name: string;
  item_id: string;
  balance: number;
  movement_count: number;
  last_movement_date: string | null;
}

export type StockStatus = 'ok' | 'low' | 'out' | 'discrepancy';

export interface SiteItemBalance {
  item: ConsumableItemRow;
  balance: number;
  status: StockStatus;
  movementCount: number;
  lastMovementDate: string | null;
}

export interface SiteInventorySummary {
  siteKey: string;
  siteName: string;
  balances: SiteItemBalance[];
  hasMovements: boolean;
  lowCount: number;
  outCount: number;
  discrepancyCount: number;
}

export interface ItemOrgSummary {
  item: ConsumableItemRow;
  totalBalance: number;
  siteBalances: Array<{ siteName: string; balance: number; status: StockStatus }>;
  lowSites: number;
  outSites: number;
  discrepancySites: number;
}

export interface InventoryStats {
  sitesWithStock: number;
  totalSites: number;
  activeItems: number;
  /** Item balances (site x consumable) that are low. */
  lowCount: number;
  /** Item balances (site x consumable) that are out. */
  outCount: number;
  discrepancyCount: number;
  /** Sites with at least one low or out item. This is the one "needs restock" meaning used app-wide. */
  restockSiteCount: number;
}

/**
 * The single definition of "needs restock": a site has at least one low or out item.
 * Discrepancies are data-quality problems, not stock levels, so they are counted separately.
 */
export function needsRestock(lowCount: number, outCount: number): boolean {
  return lowCount + outCount > 0;
}

export const CONSUMABLE_CATEGORY_LABELS: Record<ConsumableCategory, string> = {
  chlorine: 'Chlorine',
  fuel: 'Fuel',
  chemical: 'Treatment Chemical',
  lubricant: 'Oil & Lubricant',
  supplies: 'Field Supplies',
  other: 'Other',
};

export const CONSUMABLE_UNIT_OPTIONS = ['kg', 'L', 'gal', 'drum', 'bag', 'pcs', 'pack', 'box', 'm'] as const;

export const MOVEMENT_TYPE_LABELS: Record<ConsumableMovementType, string> = {
  opening_stock: 'Opening Stock',
  delivery: 'Delivery',
  manual_usage: 'Manual Usage',
  adjustment: 'Count Correction',
  transfer_in: 'Transfer In',
  transfer_out: 'Transfer Out',
  activity_usage: 'Auto · Activity Log',
  activity_delivery: 'Auto · Activity Restock',
};

export function normalizeInventorySiteKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function roundQty3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export const SACK_PACKAGED_ITEM_CODES: ReadonlySet<string> = new Set(['PAC', 'POLYMER_CATIONIC']);
export const SACK_WEIGHT_KG = 25;

export function isSackPackagedKgItem(
  item?: Pick<ConsumableItemRow, 'code' | 'name' | 'unit'> | null,
): boolean {
  if (!item || item.unit.trim().toLowerCase() !== 'kg') return false;
  if (item.code && SACK_PACKAGED_ITEM_CODES.has(item.code)) return true;
  return /poly\s*aluminum|\bpac\b|polymer/i.test(item.name);
}

export function formatInventoryQty(qty: number, unit: string): string {
  const rounded = Math.round(qty * 100) / 100;
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatInventoryQtyWithPack(
  qty: number,
  item?: Pick<ConsumableItemRow, 'code' | 'name' | 'unit'> | null,
): string {
  const base = formatInventoryQty(qty, item?.unit ?? '');
  if (!isSackPackagedKgItem(item)) return base;
  const sacks = Math.round((qty / SACK_WEIGHT_KG) * 100) / 100;
  const sacksFormatted = Number.isInteger(sacks) ? String(sacks) : sacks.toFixed(2).replace(/\.?0+$/, '');
  return `${base} (${sacksFormatted} ${Math.abs(sacks) === 1 ? 'sack' : 'sacks'})`;
}

export function computeCountAdjustmentDelta(currentBalance: number, physicalCount: number): number {
  return roundQty3(physicalCount - currentBalance);
}

export function classifyStockStatus(balance: number, threshold: number): StockStatus {
  if (balance < 0) return 'discrepancy';
  if (balance === 0) return 'out';
  if (threshold > 0 && balance <= threshold) return 'low';
  return 'ok';
}

type SiteCellAggregate = { balance: number; count: number; lastDate: string | null };

function assembleInventorySummaries(params: {
  items: ConsumableItemRow[];
  siteNameByKey: Map<string, string>;
  cellAgg: Map<string, SiteCellAggregate>;
  siteHasMovements: Set<string>;
  siteTrackedItemIds: Map<string, Set<string>>;
}): {
  sites: SiteInventorySummary[];
  itemSummaries: ItemOrgSummary[];
  stats: InventoryStats;
} {
  const { items, siteNameByKey, cellAgg, siteHasMovements, siteTrackedItemIds } = params;
  const activeItems = items.filter((it) => it.is_active);
  const sites: SiteInventorySummary[] = [];
  let lowCount = 0;
  let outCount = 0;
  let discrepancyCount = 0;
  let sitesWithStock = 0;

  const sortedSites = Array.from(siteNameByKey.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  for (const [siteKey, siteName] of sortedSites) {
    const trackedIds = siteTrackedItemIds.get(siteKey);
    const hasMovements = siteHasMovements.has(siteKey);
    const balances: SiteItemBalance[] = [];

    for (const item of activeItems) {
      const agg = cellAgg.get(`${siteKey}::${item.id}`);
      if (!agg && !trackedIds?.has(item.id)) continue;
      const balance = agg?.balance ?? 0;
      const status = classifyStockStatus(balance, Number(item.low_stock_threshold ?? 0));
      if (status === 'low') lowCount += 1;
      if (status === 'out') outCount += 1;
      if (status === 'discrepancy') discrepancyCount += 1;
      balances.push({
        item,
        balance,
        status,
        movementCount: agg?.count ?? 0,
        lastMovementDate: agg?.lastDate ?? null,
      });
    }

    if (hasMovements || balances.length > 0) sitesWithStock += 1;
    sites.push({
      siteKey,
      siteName,
      balances,
      hasMovements,
      lowCount: balances.filter((b) => b.status === 'low').length,
      outCount: balances.filter((b) => b.status === 'out').length,
      discrepancyCount: balances.filter((b) => b.status === 'discrepancy').length,
    });
  }

  const itemSummaries: ItemOrgSummary[] = activeItems.map((item) => {
    const siteBalances: Array<{ siteName: string; balance: number; status: StockStatus }> = [];
    let totalBalance = 0;
    let lowSites = 0;
    let outSites = 0;
    let discrepancySites = 0;
    for (const s of sites) {
      const found = s.balances.find((b) => b.item.id === item.id);
      if (!found) continue;
      totalBalance = roundQty3(totalBalance + found.balance);
      if (found.status === 'low') lowSites += 1;
      if (found.status === 'out') outSites += 1;
      if (found.status === 'discrepancy') discrepancySites += 1;
      siteBalances.push({ siteName: s.siteName, balance: found.balance, status: found.status });
    }
    return { item, totalBalance, siteBalances, lowSites, outSites, discrepancySites };
  });

  return {
    sites,
    itemSummaries,
    stats: {
      sitesWithStock,
      totalSites: sites.length,
      activeItems: activeItems.length,
      lowCount,
      outCount,
      discrepancyCount,
      restockSiteCount: sites.filter((s) => needsRestock(s.lowCount, s.outCount)).length,
    },
  };
}

function registerSavedSiteNames(savedSiteNames: string[]): Map<string, string> {
  const siteNameByKey = new Map<string, string>();
  for (const raw of savedSiteNames) {
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = normalizeInventorySiteKey(cleaned);
    if (!siteNameByKey.has(key)) siteNameByKey.set(key, cleaned);
  }
  return siteNameByKey;
}

export function computeInventorySummariesFromBalances(params: {
  items: ConsumableItemRow[];
  balances: DbSiteBalanceRow[];
  savedSiteNames: string[];
}): {
  sites: SiteInventorySummary[];
  itemSummaries: ItemOrgSummary[];
  stats: InventoryStats;
} {
  const { items, balances, savedSiteNames } = params;
  const itemById = new Map(items.map((it) => [it.id, it]));
  const siteNameByKey = registerSavedSiteNames(savedSiteNames);
  const cellAgg = new Map<string, SiteCellAggregate>();
  const siteHasMovements = new Set<string>();
  const siteTrackedItemIds = new Map<string, Set<string>>();

  for (const row of balances) {
    const cleaned = row.site_name.trim().replace(/\s+/g, ' ');
    const sKey = normalizeInventorySiteKey(row.site_key || cleaned);
    if (!sKey || !itemById.has(row.item_id)) continue;
    if (cleaned && !siteNameByKey.has(sKey)) siteNameByKey.set(sKey, cleaned);
    siteHasMovements.add(sKey);
    if (!siteTrackedItemIds.has(sKey)) siteTrackedItemIds.set(sKey, new Set());
    siteTrackedItemIds.get(sKey)!.add(row.item_id);

    cellAgg.set(`${sKey}::${row.item_id}`, {
      balance: roundQty3(Number(row.balance)),
      count: Number(row.movement_count ?? 0),
      lastDate: row.last_movement_date ?? null,
    });
  }

  return assembleInventorySummaries({
    items,
    siteNameByKey,
    cellAgg,
    siteHasMovements,
    siteTrackedItemIds,
  });
}

export function applyMovementsToBalances(
  balances: DbSiteBalanceRow[],
  inserted: ConsumableMovementRow[],
): DbSiteBalanceRow[] {
  if (inserted.length === 0) return balances;
  const next = balances.map((b) => ({ ...b }));
  const byKey = new Map<string, number>();
  for (let i = 0; i < next.length; i += 1) {
    const sKey = normalizeInventorySiteKey(next[i].site_key || next[i].site_name);
    byKey.set(`${sKey}::${next[i].item_id}`, i);
  }
  for (const m of inserted) {
    const cleaned = m.site_name.trim().replace(/\s+/g, ' ');
    const sKey = normalizeInventorySiteKey(cleaned);
    if (!sKey) continue;
    const cellKey = `${sKey}::${m.item_id}`;
    const idx = byKey.get(cellKey);
    if (idx === undefined) {
      byKey.set(cellKey, next.length);
      next.push({
        site_key: sKey,
        site_name: cleaned,
        item_id: m.item_id,
        balance: roundQty3(Number(m.quantity_delta)),
        movement_count: 1,
        last_movement_date: m.movement_date,
      });
    } else {
      const existing = next[idx];
      existing.balance = roundQty3(Number(existing.balance) + Number(m.quantity_delta));
      existing.movement_count = Number(existing.movement_count ?? 0) + 1;
      if (!existing.last_movement_date || m.movement_date > existing.last_movement_date) {
        existing.last_movement_date = m.movement_date;
      }
    }
  }
  return next;
}

export function applyMovementDeltaToBalances(
  balances: DbSiteBalanceRow[],
  removed: ConsumableMovementRow[],
  added: ConsumableMovementRow[],
): DbSiteBalanceRow[] {
  if (removed.length === 0 && added.length === 0) return balances;
  let next = balances.map((b) => ({ ...b }));
  const byKey = new Map<string, number>();
  for (let i = 0; i < next.length; i += 1) {
    const sKey = normalizeInventorySiteKey(next[i].site_key || next[i].site_name);
    byKey.set(`${sKey}::${next[i].item_id}`, i);
  }
  for (const m of removed) {
    const cleaned = m.site_name.trim().replace(/\s+/g, ' ');
    const sKey = normalizeInventorySiteKey(cleaned);
    if (!sKey) continue;
    const idx = byKey.get(`${sKey}::${m.item_id}`);
    if (idx === undefined) continue;
    const existing = next[idx];
    existing.balance = roundQty3(Number(existing.balance) - Number(m.quantity_delta));
    existing.movement_count = Math.max(0, Number(existing.movement_count ?? 1) - 1);
  }
  next = next.filter((b) => !(Number(b.movement_count ?? 0) <= 0 && roundQty3(Number(b.balance)) === 0));
  return applyMovementsToBalances(next, added);
}

export function computeInventorySummaries(params: {
  items: ConsumableItemRow[];
  movements: ConsumableMovementRow[];
  savedSiteNames: string[];
}): {
  sites: SiteInventorySummary[];
  itemSummaries: ItemOrgSummary[];
  stats: InventoryStats;
} {
  const { items, movements, savedSiteNames } = params;
  const itemById = new Map(items.map((it) => [it.id, it]));
  const siteNameByKey = registerSavedSiteNames(savedSiteNames);
  for (const m of movements) {
    const cleaned = m.site_name.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = normalizeInventorySiteKey(cleaned);
    if (!siteNameByKey.has(key)) siteNameByKey.set(key, cleaned);
  }

  const cellAgg = new Map<string, SiteCellAggregate>();
  const siteHasMovements = new Set<string>();
  const siteTrackedItemIds = new Map<string, Set<string>>();

  for (const m of movements) {
    const sKey = normalizeInventorySiteKey(m.site_name);
    if (!sKey || !itemById.has(m.item_id)) continue;
    siteHasMovements.add(sKey);
    if (!siteTrackedItemIds.has(sKey)) siteTrackedItemIds.set(sKey, new Set());
    siteTrackedItemIds.get(sKey)!.add(m.item_id);

    const aggKey = `${sKey}::${m.item_id}`;
    const cur = cellAgg.get(aggKey) ?? { balance: 0, count: 0, lastDate: null };
    cur.balance = roundQty3(cur.balance + Number(m.quantity_delta));
    cur.count += 1;
    if (!cur.lastDate || m.movement_date > cur.lastDate) cur.lastDate = m.movement_date;
    cellAgg.set(aggKey, cur);
  }

  return assembleInventorySummaries({
    items,
    siteNameByKey,
    cellAgg,
    siteHasMovements,
    siteTrackedItemIds,
  });
}

export function buildInventoryCsv(sites: SiteInventorySummary[]): string {
  const header = ['Site / Well', 'Consumable', 'Category', 'Balance', 'Unit', 'Low Threshold', 'Status', 'Last Movement'];
  const lines = [header.map(csvEscape).join(',')];

  for (const s of sites) {
    for (const b of s.balances) {
      lines.push(
        [
          s.siteName,
          b.item.name,
          CONSUMABLE_CATEGORY_LABELS[b.item.category] ?? b.item.category,
          roundQty3(b.balance),
          b.item.unit,
          b.item.low_stock_threshold,
          b.status.toUpperCase(),
          b.lastMovementDate ?? '',
        ]
          .map(csvEscape)
          .join(','),
      );
    }
  }
  return lines.join('\n');
}

export function formatPhpCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '—';
  const num = Number(amount);
  return `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function isMissingInventoryTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = err.message ?? '';
  return /(consumable_items|consumable_movements).*does not exist|could not find the table.*(consumable_items|consumable_movements)/i.test(
    msg,
  );
}
