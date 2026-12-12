import type { SupabaseClient } from '@supabase/supabase-js';
import { getErrorMessage } from './error-utils.ts';
import {
  buildInventoryLedgerOrFilter,
  MOVEMENT_SELECT_COLUMNS,
  MOVEMENT_SELECT_COLUMNS_LEGACY,
  type ConsumableCategory,
  type ConsumableItemRow,
  type ConsumableMovementRow,
  type DbSiteBalanceRow,
} from './inventory.ts';

export type InventoryApiClientFactory = () => SupabaseClient;

const CONSUMABLE_ITEM_COLUMNS =
  'id, organization_id, code, name, category, unit, low_stock_threshold, unit_cost, is_active, sort_order, created_at, updated_at';

export function isMissingTransferGroupErr(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  return Boolean(err && /transfer_group_id|42703/i.test(`${err.code ?? ''} ${err.message ?? ''}`));
}

export interface ConsumableMovementInsertRow {
  organization_id: string;
  item_id: string;
  site_name: string;
  movement_type: ConsumableMovementRow['movement_type'];
  quantity_delta: number;
  movement_date: string;
  transfer_group_id?: string | null;
  reference_no: string | null;
  notes: string | null;
  created_by: string | null;
}

export async function insertConsumableMovements(
  getClient: InventoryApiClientFactory,
  payloads: ConsumableMovementInsertRow[],
): Promise<{ rows: ConsumableMovementRow[]; error: string | null }> {
  try {
    const sb = getClient();
    const primaryRes = await sb
      .from('consumable_movements')
      .insert(payloads)
      .select(MOVEMENT_SELECT_COLUMNS);
    let rows = (primaryRes.data ?? []) as ConsumableMovementRow[];
    let error = primaryRes.error;
    if (isMissingTransferGroupErr(error)) {
      const legacyPayloads = payloads.map(({ transfer_group_id: _omit, ...rest }) => {
        void _omit;
        return rest;
      });
      const retryRes = await sb
        .from('consumable_movements')
        .insert(legacyPayloads)
        .select(MOVEMENT_SELECT_COLUMNS_LEGACY);
      rows = (retryRes.data ?? []) as ConsumableMovementRow[];
      error = retryRes.error;
    }
    if (error) return { rows: [], error: error.message };
    return { rows, error: null };
  } catch (ex: unknown) {
    return { rows: [], error: getErrorMessage(ex, 'Failed to save stock movement') };
  }
}

export interface SaveConsumableItemInput {
  orgId: string;
  editingId?: string | null;
  name: string;
  category: ConsumableCategory;
  unit: string;
  lowStockThreshold: number;
  unitCost: number;
}

export async function saveConsumableItem(
  getClient: InventoryApiClientFactory,
  input: SaveConsumableItemInput,
): Promise<{ data: ConsumableItemRow | null; error: string | null }> {
  try {
    const sb = getClient();
    if (input.editingId) {
      const { data, error } = await sb
        .from('consumable_items')
        .update({
          name: input.name,
          category: input.category,
          unit: input.unit,
          low_stock_threshold: input.lowStockThreshold,
          unit_cost: input.unitCost,
          updated_at: new Date().toISOString(),
        })
        .eq('id', input.editingId)
        .select(CONSUMABLE_ITEM_COLUMNS)
        .single();
      if (error) return { data: null, error: error.message };
      return { data: data as ConsumableItemRow, error: null };
    }
    const { data, error } = await sb
      .from('consumable_items')
      .insert({
        organization_id: input.orgId,
        name: input.name,
        category: input.category,
        unit: input.unit,
        low_stock_threshold: input.lowStockThreshold,
        unit_cost: input.unitCost,
        sort_order: 200,
      })
      .select(CONSUMABLE_ITEM_COLUMNS)
      .single();
    if (error) return { data: null, error: error.message };
    return { data: data as ConsumableItemRow, error: null };
  } catch (ex: unknown) {
    return { data: null, error: getErrorMessage(ex, 'Failed to save consumable item') };
  }
}

export async function updateManualConsumableMovement(
  getClient: InventoryApiClientFactory,
  movementId: string,
  payload: {
    item_id: string;
    site_name: string;
    movement_type: 'opening_stock' | 'delivery' | 'manual_usage' | 'adjustment';
    quantity_delta: number;
    movement_date: string;
    reference_no: string | null;
    notes: string | null;
  },
): Promise<{ updated: ConsumableMovementRow | null; error: string | null }> {
  try {
    const sb = getClient();
    const primaryRes = await sb
      .from('consumable_movements')
      .update(payload)
      .eq('id', movementId)
      .is('activity_id', null)
      .select(MOVEMENT_SELECT_COLUMNS);
    let rows = (primaryRes.data ?? []) as ConsumableMovementRow[];
    let error = primaryRes.error;
    if (isMissingTransferGroupErr(error)) {
      const retry = await sb
        .from('consumable_movements')
        .update(payload)
        .eq('id', movementId)
        .is('activity_id', null)
        .select(MOVEMENT_SELECT_COLUMNS_LEGACY);
      rows = (retry.data ?? []) as ConsumableMovementRow[];
      error = retry.error;
    }
    if (error) return { updated: null, error: error.message };
    const updated = rows.length > 0 ? rows[0] : null;
    if (!updated) {
      return {
        updated: null,
        error: 'Unable to update this entry (it may have been deleted or locked).',
      };
    }
    return { updated, error: null };
  } catch (ex: unknown) {
    return { updated: null, error: getErrorMessage(ex, 'Failed to update stock movement') };
  }
}

export async function deleteManualConsumableMovement(
  getClient: InventoryApiClientFactory,
  opts: { id: string; transferGroupId?: string | null; isPairedTransfer: boolean },
): Promise<{ deletedRows: ConsumableMovementRow[]; error: string | null }> {
  try {
    const sb = getClient();
    const runDelete = (cols: typeof MOVEMENT_SELECT_COLUMNS | typeof MOVEMENT_SELECT_COLUMNS_LEGACY) => {
      const q = sb.from('consumable_movements').delete();
      const filtered =
        opts.isPairedTransfer && opts.transferGroupId
          ? q.eq('transfer_group_id', opts.transferGroupId)
          : q.eq('id', opts.id);
      return filtered.is('activity_id', null).select(cols);
    };
    const primaryRes = await runDelete(MOVEMENT_SELECT_COLUMNS);
    const primaryData: unknown = primaryRes.data;
    let deletedRows = (primaryData ?? []) as ConsumableMovementRow[];
    let error = primaryRes.error;
    if (isMissingTransferGroupErr(error)) {
      const retry = await runDelete(MOVEMENT_SELECT_COLUMNS_LEGACY);
      const retryData: unknown = retry.data;
      deletedRows = (retryData ?? []) as ConsumableMovementRow[];
      error = retry.error;
    }
    if (error) return { deletedRows: [], error: error.message };
    if (deletedRows.length === 0) {
      return {
        deletedRows: [],
        error: 'Unable to delete this entry (it may have already been removed or locked).',
      };
    }
    return { deletedRows, error: null };
  } catch (ex: unknown) {
    return { deletedRows: [], error: getErrorMessage(ex, 'Failed to delete stock movement') };
  }
}

export async function fetchConsumableSiteBalancesRpc(
  getClient: InventoryApiClientFactory,
): Promise<DbSiteBalanceRow[] | null> {
  const sb = getClient();
  if (typeof sb.rpc !== 'function') return null;
  try {
    const { data, error } = await sb.rpc('get_consumable_site_balances');
    if (!error && Array.isArray(data)) {
      return data as DbSiteBalanceRow[];
    }
  } catch {
    /* keep optimistic local delta balance update */
  }
  return null;
}

export async function fetchConsumableMovementsPage(
  getClient: InventoryApiClientFactory,
  params: {
    from: number;
    to: number;
    source: 'all' | 'auto' | 'manual';
    itemId: string;
    searchQuery: string;
    items: ConsumableItemRow[];
  },
): Promise<{
  rows: ConsumableMovementRow[];
  count: number | null;
  error: string | null;
}> {
  const runWithCols = (cols: typeof MOVEMENT_SELECT_COLUMNS | typeof MOVEMENT_SELECT_COLUMNS_LEGACY) => {
    let query = getClient().from('consumable_movements').select(cols, { count: 'exact' });
    if (params.source === 'auto') {
      query = query.not('activity_id', 'is', null);
    } else if (params.source === 'manual') {
      query = query.is('activity_id', null);
    }
    if (params.itemId !== 'all') {
      query = query.eq('item_id', params.itemId);
    }
    const token = params.searchQuery.trim().toLowerCase();
    if (token) {
      const matchingItemIds = params.items
        .filter((it) => it.name.toLowerCase().includes(token))
        .map((it) => it.id);
      const orFilter = buildInventoryLedgerOrFilter(params.searchQuery, matchingItemIds);
      if (orFilter) {
        query = query.or(orFilter);
      }
    }
    return query
      .order('movement_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(params.from, params.to);
  };

  let res = await runWithCols(MOVEMENT_SELECT_COLUMNS);
  if (isMissingTransferGroupErr(res.error)) {
    res = await runWithCols(MOVEMENT_SELECT_COLUMNS_LEGACY);
  }
  if (res.error) return { rows: [], count: null, error: res.error.message };
  const pageData: unknown = res.data;
  return {
    rows: (pageData ?? []) as ConsumableMovementRow[],
    count: typeof res.count === 'number' ? res.count : null,
    error: null,
  };
}

export async function setConsumableItemActive(
  getClient: InventoryApiClientFactory,
  itemId: string,
  nextActive: boolean,
): Promise<{ data: ConsumableItemRow | null; error: string | null }> {
  try {
    const { data, error } = await getClient()
      .from('consumable_items')
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', itemId)
      .select(CONSUMABLE_ITEM_COLUMNS)
      .single();
    if (error) return { data: null, error: error.message };
    return { data: data as ConsumableItemRow, error: null };
  } catch (ex: unknown) {
    return { data: null, error: getErrorMessage(ex, 'Failed to update consumable') };
  }
}
