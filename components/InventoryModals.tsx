'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import {
  appendCorrectionNote,
  CONSUMABLE_CATEGORY_LABELS,
  CONSUMABLE_UNIT_OPTIONS,
  computeCountAdjustmentDelta,
  formatInventoryQty,
  formatInventoryQtyWithPack,
  isPairedManualTransfer,
  MOVEMENT_SELECT_COLUMNS,
  MOVEMENT_SELECT_COLUMNS_LEGACY,
  MOVEMENT_TYPE_LABELS,
  normalizeInventorySiteKey,
  roundQty3,
  type ConsumableCategory,
  type ConsumableItemRow,
  type ConsumableMovementRow,
} from '@/lib/inventory';
import { convertTransferQtyToBase, getTransferPackOptions } from '@/lib/stock-transfer';

function isMissingTransferGroupErr(err: { code?: string; message?: string } | null | undefined): boolean {
  return Boolean(err && /transfer_group_id|42703/i.test(`${err.code ?? ''} ${err.message ?? ''}`));
}

export type MovementActionKind = 'delivery' | 'opening_stock' | 'adjustment' | 'manual_usage' | 'transfer';

export interface StockMovementModalProps {
  open: boolean;
  orgId: string;
  userId: string;
  today: string;
  items: ConsumableItemRow[];
  siteNames: string[];
  currentBalanceBySiteItem: Map<string, number>;
  initialAction?: MovementActionKind;
  initialSite?: string;
  initialItemId?: string;
  onClose: () => void;
  onSaved: (inserted: ConsumableMovementRow[]) => void;
}

const ACTION_LABELS: Record<MovementActionKind, string> = {
  delivery: 'Stock Delivery (+)',
  opening_stock: 'Opening Stock (+)',
  adjustment: 'Count Correction (=)',
  manual_usage: 'Manual Usage (−)',
  transfer: 'Transfer Between Sites',
};

export function StockMovementModal(p: StockMovementModalProps) {
  const activeItems = p.items.filter((it) => it.is_active);
  const defaultSite = p.initialSite ?? p.siteNames[0] ?? '';
  const defaultItemId = p.initialItemId ?? activeItems[0]?.id ?? '';
  const [action, setAction] = useState<MovementActionKind>(p.initialAction ?? 'delivery');
  const [siteName, setSiteName] = useState(defaultSite);
  const [destSiteName, setDestSiteName] = useState('');
  const [itemId, setItemId] = useState(defaultItemId);
  const [packUnit, setPackUnit] = useState('');
  const [quantityInput, setQuantityInput] = useState('');
  const [movementDate, setMovementDate] = useState(p.today);
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!p.open) return;
    setAction(p.initialAction ?? 'delivery');
    setSiteName(defaultSite);
    setDestSiteName('');
    setItemId(defaultItemId);
    setPackUnit('');
    setQuantityInput('');
    setMovementDate(p.today);
    setReferenceNo('');
    setNotes('');
    setErr('');
  }, [p.open, p.initialAction, defaultSite, defaultItemId, p.today]);

  if (!p.open) return null;

  const selectedItem = activeItems.find((it) => it.id === itemId) ?? activeItems[0];
  const packOptions = action !== 'adjustment' ? getTransferPackOptions(selectedItem?.code) : [];
  const activePackId =
    packOptions.length > 1 && packOptions.some((opt) => opt.id === packUnit)
      ? packUnit
      : (selectedItem?.unit ?? '');
  const siteKey = normalizeInventorySiteKey(siteName);
  const currentBal = selectedItem && siteKey ? (p.currentBalanceBySiteItem.get(`${siteKey}::${selectedItem.id}`) ?? 0) : 0;
  const destKey = action === 'transfer' ? normalizeInventorySiteKey(destSiteName) : '';
  const destBal = selectedItem && destKey ? (p.currentBalanceBySiteItem.get(`${destKey}::${selectedItem.id}`) ?? 0) : 0;
  const parsedQty = Number(quantityInput);
  const hasValidNum = quantityInput.trim() !== '' && Number.isFinite(parsedQty);
  const effectiveQty =
    hasValidNum && action !== 'adjustment' && packOptions.length > 1 && selectedItem?.code
      ? convertTransferQtyToBase(parsedQty, selectedItem.code, activePackId)
      : parsedQty;
  const activePackPreset = packOptions.find((opt) => opt.id === activePackId);
  const adjDelta = action === 'adjustment' && hasValidNum ? computeCountAdjustmentDelta(currentBal, parsedQty) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (!selectedItem) { setErr('Create or activate a consumable item first.'); return; }
    const cleanSite = siteName.trim().replace(/\s+/g, ' ');
    if (!cleanSite) { setErr('Enter or pick a well / pump site.'); return; }
    if (!hasValidNum) { setErr('Enter a valid quantity.'); return; }

    const cleanNote = notes.trim() || null;
    const cleanRef = referenceNo.trim() || null;
    const sb = supabaseBrowser();

    const payloads: Array<{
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
    }> = [];

    if (action === 'adjustment') {
      if (parsedQty < 0) { setErr('Physical count cannot be negative.'); return; }
      const delta = computeCountAdjustmentDelta(currentBal, parsedQty);
      if (delta === 0) { setErr('Physical count already matches the current balance.'); return; }
      payloads.push({
        organization_id: p.orgId,
        item_id: selectedItem.id,
        site_name: cleanSite,
        movement_type: 'adjustment',
        quantity_delta: delta,
        movement_date: movementDate || p.today,
        reference_no: cleanRef,
        notes: cleanNote ?? `Physical count set to ${formatInventoryQty(parsedQty, selectedItem.unit)}`,
        created_by: p.userId || null,
      });
    } else if (action === 'transfer') {
      const cleanDest = destSiteName.trim().replace(/\s+/g, ' ');
      const qty = roundQty3(effectiveQty);
      if (qty <= 0) { setErr('Transfer quantity must be greater than 0.'); return; }
      if (!cleanDest) { setErr('Enter a destination site for the transfer.'); return; }
      if (normalizeInventorySiteKey(cleanDest) === normalizeInventorySiteKey(cleanSite)) {
        setErr('Source and destination sites must be different.');
        return;
      }
      const transferGroupId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : null;
      const packTag =
        activePackPreset && activePackPreset.factor > 1
          ? `${parsedQty} × ${activePackPreset.shortLabel}${Math.abs(parsedQty) === 1 ? '' : 's'}`
          : '';
      const outNoteBase = cleanNote ? `${cleanNote} (To: ${cleanDest})` : `Transferred to ${cleanDest}`;
      const inNoteBase = cleanNote ? `${cleanNote} (From: ${cleanSite})` : `Transferred from ${cleanSite}`;
      payloads.push(
        {
          organization_id: p.orgId,
          item_id: selectedItem.id,
          site_name: cleanSite,
          movement_type: 'transfer_out',
          quantity_delta: -qty,
          movement_date: movementDate || p.today,
          ...(transferGroupId ? { transfer_group_id: transferGroupId } : {}),
          reference_no: cleanRef,
          notes: packTag ? `${outNoteBase} [${packTag}]` : outNoteBase,
          created_by: p.userId || null,
        },
        {
          organization_id: p.orgId,
          item_id: selectedItem.id,
          site_name: cleanDest,
          movement_type: 'transfer_in',
          quantity_delta: qty,
          movement_date: movementDate || p.today,
          ...(transferGroupId ? { transfer_group_id: transferGroupId } : {}),
          reference_no: cleanRef,
          notes: packTag ? `${inNoteBase} [${packTag}]` : inNoteBase,
          created_by: p.userId || null,
        },
      );
    } else {
      const qty = roundQty3(effectiveQty);
      if (qty <= 0) { setErr('Quantity must be greater than 0.'); return; }
      payloads.push({
        organization_id: p.orgId,
        item_id: selectedItem.id,
        site_name: cleanSite,
        movement_type: action,
        quantity_delta: action === 'manual_usage' ? -qty : qty,
        movement_date: movementDate || p.today,
        reference_no: cleanRef,
        notes: cleanNote,
        created_by: p.userId || null,
      });
    }

    setBusy(true);
    try {
      const primaryRes = await sb
        .from('consumable_movements')
        .insert(payloads)
        .select(MOVEMENT_SELECT_COLUMNS);
      let rows = (primaryRes.data ?? []) as unknown as ConsumableMovementRow[];
      let error = primaryRes.error;
      if (isMissingTransferGroupErr(error)) {
        const legacyPayloads = payloads.map(({ transfer_group_id: _omit, ...rest }) => rest);
        const retryRes = await sb.from('consumable_movements').insert(legacyPayloads).select(MOVEMENT_SELECT_COLUMNS_LEGACY);
        rows = (retryRes.data ?? []) as unknown as ConsumableMovementRow[];
        error = retryRes.error;
      }
      if (error) {
        setErr(error.message);
        return;
      }
      p.onSaved(rows);
      p.onClose();
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to save stock movement'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={p.onClose}>
      <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="Record stock movement" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 10px' }}>Record Stock Movement</h3>
        <form onSubmit={(e) => void submit(e)} style={{ display: 'grid', gap: 10 }}>
          <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
            Action
            <select
              className="input"
              aria-label="Movement Action"
              value={action}
              onChange={(e) => setAction(e.target.value as MovementActionKind)}
            >
              {(Object.keys(ACTION_LABELS) as MovementActionKind[]).map((k) => (
                <option key={k} value={k}>{ACTION_LABELS[k]}</option>
              ))}
            </select>
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
              {action === 'transfer' ? 'From Site / Well' : 'Well / Pump Site'}
              <input
                className="input"
                aria-label={action === 'transfer' ? 'From Site / Well' : 'Well / Pump Site'}
                list="inventory-site-options"
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="e.g. Well 4 BAR"
                required
              />
            </label>
            {action === 'transfer' && (
              <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
                To Site / Well
                <input
                  className="input"
                  aria-label="To Site / Well"
                  list="inventory-site-options"
                  value={destSiteName}
                  onChange={(e) => setDestSiteName(e.target.value)}
                  placeholder="Destination site"
                  required
                />
              </label>
            )}
            <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
              Consumable Item
              <select
                className="input"
                aria-label="Consumable Item"
                value={selectedItem?.id ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const nextItem = activeItems.find((it) => it.id === nextId);
                  setItemId(nextId);
                  setPackUnit(nextItem?.unit ?? '');
                }}
                required
              >
                {activeItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.unit})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <datalist id="inventory-site-options">
            {p.siteNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          {selectedItem && siteName.trim() && (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '6px 10px', borderRadius: 6, background: 'var(--surface-muted)', display: 'grid', gap: 4 }}>
              <div>
                Current balance at <b>{siteName.trim()}</b>: <b>{formatInventoryQty(currentBal, selectedItem.unit)}</b>
                {action === 'transfer' && hasValidNum && effectiveQty > 0 && (
                  <span>
                    {' '}→ After transfer: <b>{formatInventoryQty(roundQty3(currentBal - effectiveQty), selectedItem.unit)}</b>
                  </span>
                )}
                {action === 'transfer' && destSiteName.trim() && (
                  <span>
                    {' '}· To <b>{destSiteName.trim()}</b>: <b>{formatInventoryQty(destBal, selectedItem.unit)}</b>
                    {hasValidNum && effectiveQty > 0 ? ` → ${formatInventoryQty(roundQty3(destBal + effectiveQty), selectedItem.unit)}` : ''}
                  </span>
                )}
                {adjDelta !== null && (
                  <span>
                    {' '}→ Adjustment: <b style={{ color: adjDelta >= 0 ? 'var(--ok-fg)' : 'var(--danger)' }}>
                      {adjDelta >= 0 ? '+' : ''}{formatInventoryQty(adjDelta, selectedItem.unit)}
                    </b>
                  </span>
                )}
              </div>
              {action === 'transfer' && hasValidNum && effectiveQty > currentBal && (
                <div style={{ color: 'var(--warn-fg, #b45309)', fontWeight: 600 }}>
                  Heads-up: transfer exceeds current recorded balance at {siteName.trim()} ({formatInventoryQty(currentBal, selectedItem.unit)}).
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              {action === 'adjustment'
                ? `Physical Count (${selectedItem?.unit ?? ''})`
                : packOptions.length > 1
                  ? 'Quantity'
                  : `Quantity (${selectedItem?.unit ?? ''})`}
              <input
                className="input"
                aria-label={action === 'adjustment' ? 'Physical Count' : 'Quantity'}
                type="number"
                step="0.001"
                min={action === 'adjustment' ? '0' : '0.001'}
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                placeholder="0"
                required
              />
            </label>
            {packOptions.length > 1 && selectedItem && (
              <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
                Pack / Unit {hasValidNum && activePackPreset && activePackPreset.factor > 1 ? `(= ${formatInventoryQty(effectiveQty, selectedItem.unit)})` : ''}
                <select
                  className="input"
                  aria-label="Pack / Unit"
                  value={activePackId}
                  onChange={(e) => setPackUnit(e.target.value)}
                >
                  {packOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              Date
              <input
                className="input"
                aria-label="Movement Date"
                type="date"
                value={movementDate}
                onChange={(e) => setMovementDate(e.target.value)}
                required
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              DR / Receipt # (optional)
              <input
                className="input"
                aria-label="DR / Receipt #"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="DR-2026-001"
              />
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              Notes (optional)
              <input
                className="input"
                aria-label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Supplier, physical count note..."
              />
            </label>
          </div>

          {err && <div role="alert" style={{ fontSize: 12.5, color: 'var(--danger)' }}>{err}</div>}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={p.onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Movement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface ConsumableItemModalProps {
  open: boolean;
  orgId: string;
  editing: ConsumableItemRow | null;
  onClose: () => void;
  onSaved: (item: ConsumableItemRow, isEdit: boolean) => void;
}

export function ConsumableItemModal(p: ConsumableItemModalProps) {
  const [name, setName] = useState(p.editing?.name ?? '');
  const [category, setCategory] = useState<ConsumableCategory>(p.editing?.category ?? 'supplies');
  const [unit, setUnit] = useState(p.editing?.unit ?? 'pcs');
  const [threshold, setThreshold] = useState(p.editing ? String(p.editing.low_stock_threshold) : '5');
  const [unitCost, setUnitCost] = useState(p.editing?.unit_cost != null ? String(p.editing.unit_cost) : '0');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!p.open) return;
    setName(p.editing?.name ?? '');
    setCategory(p.editing?.category ?? 'supplies');
    setUnit(p.editing?.unit ?? 'pcs');
    setThreshold(p.editing ? String(p.editing.low_stock_threshold) : '5');
    setUnitCost(p.editing?.unit_cost != null ? String(p.editing.unit_cost) : '0');
    setErr('');
  }, [p.open, p.editing]);

  if (!p.open) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    const cleanName = name.trim();
    const cleanUnit = unit.trim();
    const numThreshold = Number(threshold || '0');
    const numUnitCost = Number(unitCost || '0');
    if (!cleanName) { setErr('Item name is required.'); return; }
    if (!cleanUnit) { setErr('Unit is required.'); return; }
    if (!Number.isFinite(numThreshold) || numThreshold < 0) { setErr('Low-stock threshold must be 0 or greater.'); return; }
    if (!Number.isFinite(numUnitCost) || numUnitCost < 0) { setErr('Unit cost must be 0 or greater.'); return; }

    setBusy(true);
    try {
      const sb = supabaseBrowser();
      const roundedCost = Math.round(numUnitCost * 10000) / 10000;
      if (p.editing) {
        const { data, error } = await sb
          .from('consumable_items')
          .update({
            name: cleanName,
            category,
            unit: cleanUnit,
            low_stock_threshold: roundQty3(numThreshold),
            unit_cost: roundedCost,
            updated_at: new Date().toISOString(),
          })
          .eq('id', p.editing.id)
          .select('id, organization_id, code, name, category, unit, low_stock_threshold, unit_cost, is_active, sort_order, created_at, updated_at')
          .single();
        if (error) { setErr(error.message); return; }
        p.onSaved(data as ConsumableItemRow, true);
      } else {
        const { data, error } = await sb
          .from('consumable_items')
          .insert({
            organization_id: p.orgId,
            name: cleanName,
            category,
            unit: cleanUnit,
            low_stock_threshold: roundQty3(numThreshold),
            unit_cost: roundedCost,
            sort_order: 200,
          })
          .select('id, organization_id, code, name, category, unit, low_stock_threshold, unit_cost, is_active, sort_order, created_at, updated_at')
          .single();
        if (error) { setErr(error.message); return; }
        p.onSaved(data as ConsumableItemRow, false);
      }
      p.onClose();
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to save consumable item'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={p.onClose}>
      <div className="modal-sheet" role="dialog" aria-modal="true" aria-label={p.editing ? 'Edit consumable item' : 'Add consumable item'} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 10px' }}>{p.editing ? 'Edit Consumable Item' : 'Add Consumable Item'}</h3>
        <form onSubmit={(e) => void submit(e)} style={{ display: 'grid', gap: 10 }}>
          <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
            Item Name
            <input
              className="input"
              aria-label="Item Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Engine Oil 15W-40, Salt Tablets"
              required
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              Category
              <select
                className="input"
                aria-label="Category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ConsumableCategory)}
              >
                {(Object.keys(CONSUMABLE_CATEGORY_LABELS) as ConsumableCategory[]).map((c) => (
                  <option key={c} value={c}>{CONSUMABLE_CATEGORY_LABELS[c]}</option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              Unit
              <input
                className="input"
                aria-label="Unit"
                list="inventory-unit-options"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="kg, L, pcs"
                required
              />
            </label>
          </div>
          <datalist id="inventory-unit-options">
            {CONSUMABLE_UNIT_OPTIONS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
              Low-Stock Alert Threshold (per site, 0 = none)
              <input
                className="input"
                aria-label="Low-Stock Threshold"
                type="number"
                step="0.001"
                min="0"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
              Unit Cost (₱ per {unit.trim() || 'unit'})
              <input
                className="input"
                aria-label="Unit Cost (PHP)"
                type="number"
                step="0.01"
                min="0"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
              />
            </label>
          </div>
          {err && <div role="alert" style={{ fontSize: 12.5, color: 'var(--danger)' }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={p.onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : p.editing ? 'Save Changes' : 'Add Consumable'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

type EditableMovementKind = 'opening_stock' | 'delivery' | 'manual_usage' | 'adjustment';

const EDITABLE_MOVEMENT_LABELS: Record<EditableMovementKind, string> = {
  opening_stock: 'Opening Stock (+)',
  delivery: 'Stock Delivery (+)',
  manual_usage: 'Manual Usage (−)',
  adjustment: 'Count Correction (± delta)',
};

export interface EditMovementModalProps {
  open: boolean;
  movement: ConsumableMovementRow | null;
  items: ConsumableItemRow[];
  siteNames: string[];
  onClose: () => void;
  onSaved: (previous: ConsumableMovementRow, updated: ConsumableMovementRow) => void;
}

/** Modal for Admin/Manager correction of a manual single-site movement entry (never auto-synced logs). */
export function EditMovementModal(p: EditMovementModalProps) {
  const m = p.movement;
  const selectableItems = p.items.filter((it) => it.is_active || it.id === m?.item_id);
  const [movementType, setMovementType] = useState<EditableMovementKind>('delivery');
  const [siteName, setSiteName] = useState('');
  const [itemId, setItemId] = useState('');
  const [packUnit, setPackUnit] = useState('');
  const [quantityInput, setQuantityInput] = useState('');
  const [movementDate, setMovementDate] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!p.open || !m) return;
    const initKind: EditableMovementKind =
      m.movement_type === 'opening_stock' ||
      m.movement_type === 'delivery' ||
      m.movement_type === 'manual_usage' ||
      m.movement_type === 'adjustment'
        ? m.movement_type
        : 'delivery';
    const initItem = p.items.find((it) => it.id === m.item_id);
    setMovementType(initKind);
    setSiteName(m.site_name);
    setItemId(m.item_id);
    setPackUnit(initItem?.unit ?? '');
    setQuantityInput(
      initKind === 'adjustment'
        ? String(Number(m.quantity_delta))
        : String(Math.abs(Number(m.quantity_delta))),
    );
    setMovementDate(m.movement_date);
    setReferenceNo(m.reference_no ?? '');
    setNotes(m.notes ?? '');
    setCorrectionReason('');
    setErr('');
  }, [p.open, m, p.items]);

  if (!p.open || !m) return null;

  const selectedItem = selectableItems.find((it) => it.id === itemId) ?? selectableItems[0];
  const prevItem = p.items.find((it) => it.id === m.item_id);
  const packOptions = movementType !== 'adjustment' ? getTransferPackOptions(selectedItem?.code) : [];
  const activePackId =
    packOptions.length > 1 && packOptions.some((opt) => opt.id === packUnit)
      ? packUnit
      : (selectedItem?.unit ?? '');
  const parsedQty = Number(quantityInput);
  const hasValidNum = quantityInput.trim() !== '' && Number.isFinite(parsedQty);
  const effectiveQty =
    hasValidNum && movementType !== 'adjustment' && packOptions.length > 1 && selectedItem?.code
      ? convertTransferQtyToBase(parsedQty, selectedItem.code, activePackId)
      : parsedQty;
  const activePackPreset = packOptions.find((opt) => opt.id === activePackId);

  const previewDelta = !hasValidNum
    ? null
    : movementType === 'adjustment'
      ? roundQty3(parsedQty)
      : movementType === 'manual_usage'
        ? -roundQty3(effectiveQty)
        : roundQty3(effectiveQty);
  const sameSiteAndItem =
    selectedItem &&
    selectedItem.id === m.item_id &&
    normalizeInventorySiteKey(siteName) === normalizeInventorySiteKey(m.site_name);
  const netDelta = previewDelta !== null && sameSiteAndItem ? roundQty3(previewDelta - Number(m.quantity_delta)) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!m) return;
    setErr('');
    if (!selectedItem) { setErr('Select a valid consumable item.'); return; }
    const cleanSite = siteName.trim().replace(/\s+/g, ' ');
    if (!cleanSite) { setErr('Enter or pick a well / pump site.'); return; }
    if (!hasValidNum) { setErr('Enter a valid quantity.'); return; }
    if (!movementDate) { setErr('Movement date is required.'); return; }

    let nextDelta: number;
    if (movementType === 'adjustment') {
      nextDelta = roundQty3(parsedQty);
      if (nextDelta === 0) {
        setErr('Adjustment delta cannot be 0 (delete the entry instead if it should be removed).');
        return;
      }
    } else {
      const qty = roundQty3(effectiveQty);
      if (qty <= 0) { setErr('Quantity must be greater than 0.'); return; }
      nextDelta = movementType === 'manual_usage' ? -qty : qty;
    }

    setBusy(true);
    try {
      const sb = supabaseBrowser();
      const payload = {
        item_id: selectedItem.id,
        site_name: cleanSite,
        movement_type: movementType,
        quantity_delta: nextDelta,
        movement_date: movementDate,
        reference_no: referenceNo.trim() || null,
        notes: appendCorrectionNote(notes, correctionReason),
      };
      const primaryRes = await sb
        .from('consumable_movements')
        .update(payload)
        .eq('id', m.id)
        .is('activity_id', null)
        .select(MOVEMENT_SELECT_COLUMNS);
      let rows = (primaryRes.data ?? []) as unknown as ConsumableMovementRow[];
      let error = primaryRes.error;
      if (isMissingTransferGroupErr(error)) {
        const retry = await sb
          .from('consumable_movements')
          .update(payload)
          .eq('id', m.id)
          .is('activity_id', null)
          .select(MOVEMENT_SELECT_COLUMNS_LEGACY);
        rows = (retry.data ?? []) as unknown as ConsumableMovementRow[];
        error = retry.error;
      }
      if (error) { setErr(error.message); return; }
      const updated = rows.length > 0 ? rows[0] : null;
      if (!updated) {
        setErr('Unable to update this entry (it may have been deleted or locked).');
        return;
      }
      p.onSaved(m, updated);
      p.onClose();
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to update stock movement'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={() => { if (!busy) p.onClose(); }}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Edit manual stock movement"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ margin: '0 0 10px' }}>Edit Manual Stock Entry</h3>
        <form onSubmit={(e) => void submit(e)} style={{ display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '7px 10px', borderRadius: 6, background: 'var(--surface-muted)', display: 'grid', gap: 3 }}>
            <div>
              Original: <b>{Number(m.quantity_delta) > 0 ? '+' : ''}{formatInventoryQtyWithPack(Number(m.quantity_delta), prevItem)}</b> at <b>{m.site_name}</b> ({m.movement_date})
            </div>
            {previewDelta !== null && selectedItem && (
              <div>
                Updated: <b>{previewDelta > 0 ? '+' : ''}{formatInventoryQtyWithPack(previewDelta, selectedItem)}</b> at <b>{siteName.trim() || m.site_name}</b>
                {netDelta !== null && (
                  <span>
                    {' '}· Net stock impact:{' '}
                    <b style={{ color: netDelta > 0 ? 'var(--ok-fg)' : netDelta < 0 ? 'var(--danger)' : undefined }}>
                      {netDelta > 0 ? '+' : ''}{formatInventoryQty(netDelta, selectedItem.unit)}
                    </b>
                  </span>
                )}
              </div>
            )}
          </div>

          <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
            Movement Type
            <select
              className="input"
              aria-label="Edit Movement Type"
              value={movementType}
              onChange={(e) => setMovementType(e.target.value as EditableMovementKind)}
            >
              {(Object.keys(EDITABLE_MOVEMENT_LABELS) as EditableMovementKind[]).map((k) => (
                <option key={k} value={k}>{EDITABLE_MOVEMENT_LABELS[k]}</option>
              ))}
            </select>
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
              Well / Pump Site
              <input
                className="input"
                aria-label="Edit Site / Well"
                list="edit-movement-site-options"
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                required
              />
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
              Consumable Item
              <select
                className="input"
                aria-label="Edit Consumable Item"
                value={selectedItem?.id ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const nextItem = selectableItems.find((it) => it.id === nextId);
                  setItemId(nextId);
                  setPackUnit(nextItem?.unit ?? '');
                }}
                required
              >
                {selectableItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.unit}){it.is_active ? '' : ' [Inactive]'}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <datalist id="edit-movement-site-options">
            {p.siteNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              {movementType === 'adjustment'
                ? `Adjustment Delta (${selectedItem?.unit ?? ''})`
                : packOptions.length > 1
                  ? 'Quantity'
                  : `Quantity (${selectedItem?.unit ?? ''})`}
              <input
                className="input"
                aria-label="Edit Quantity"
                type="number"
                step="0.001"
                min={movementType === 'adjustment' ? undefined : '0.001'}
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                required
              />
            </label>
            {packOptions.length > 1 && selectedItem && (
              <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
                Pack / Unit {hasValidNum && activePackPreset && activePackPreset.factor > 1 ? `(= ${formatInventoryQty(effectiveQty, selectedItem.unit)})` : ''}
                <select
                  className="input"
                  aria-label="Edit Pack / Unit"
                  value={activePackId}
                  onChange={(e) => setPackUnit(e.target.value)}
                >
                  {packOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              Date
              <input
                className="input"
                aria-label="Edit Movement Date"
                type="date"
                value={movementDate}
                onChange={(e) => setMovementDate(e.target.value)}
                required
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              DR / Receipt # (optional)
              <input
                className="input"
                aria-label="Edit DR / Receipt #"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="DR-2026-001"
              />
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, minWidth: 0, display: 'grid', gap: 4 }}>
              Notes (optional)
              <input
                className="input"
                aria-label="Edit Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Entry notes..."
              />
            </label>
          </div>

          <label style={{ fontSize: 12, fontWeight: 600, display: 'grid', gap: 4 }}>
            Correction Reason (optional, appended to audit notes)
            <input
              className="input"
              aria-label="Correction Reason"
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
              placeholder="e.g. Typo on delivery receipt weight"
            />
          </label>

          {err && <div role="alert" style={{ fontSize: 12.5, color: 'var(--danger)' }}>{err}</div>}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={p.onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Correction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface DeleteMovementModalProps {
  open: boolean;
  movement: ConsumableMovementRow | null;
  item: ConsumableItemRow | undefined;
  onClose: () => void;
  onDeleted: (deletedRows: ConsumableMovementRow[]) => void;
}

/** Confirmation modal to delete a manual inventory entry (or both paired manual transfer legs atomically). */
export function DeleteMovementModal(p: DeleteMovementModalProps) {
  const m = p.movement;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (p.open) setErr('');
  }, [p.open, m?.id]);

  if (!p.open || !m) return null;

  const isPairedTransfer = Boolean(isPairedManualTransfer(m) && m.transfer_group_id);
  const isPositive = Number(m.quantity_delta) > 0;

  async function confirmDelete() {
    if (!m) return;
    setErr('');
    setBusy(true);
    try {
      const sb = supabaseBrowser();
      const runDelete = (cols: typeof MOVEMENT_SELECT_COLUMNS | typeof MOVEMENT_SELECT_COLUMNS_LEGACY) => {
        const q = sb.from('consumable_movements').delete();
        const filtered =
          isPairedTransfer && m.transfer_group_id
            ? q.eq('transfer_group_id', m.transfer_group_id)
            : q.eq('id', m.id);
        return filtered.is('activity_id', null).select(cols);
      };
      const primaryRes = await runDelete(MOVEMENT_SELECT_COLUMNS);
      let deletedRows = (primaryRes.data ?? []) as unknown as ConsumableMovementRow[];
      let error = primaryRes.error;
      if (isMissingTransferGroupErr(error)) {
        const retry = await runDelete(MOVEMENT_SELECT_COLUMNS_LEGACY);
        deletedRows = (retry.data ?? []) as unknown as ConsumableMovementRow[];
        error = retry.error;
      }
      if (error) { setErr(error.message); return; }
      if (deletedRows.length === 0) {
        setErr('Unable to delete this entry (it may have already been removed or locked).');
        return;
      }
      p.onDeleted(deletedRows);
      p.onClose();
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to delete stock movement'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={() => { if (!busy) p.onClose(); }}>
      <div
        className="modal-sheet modal-sheet-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Delete manual stock movement"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ margin: '0 0 10px' }}>
          {isPairedTransfer ? 'Delete Paired Stock Transfer?' : 'Delete Manual Stock Entry?'}
        </h3>
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-muted)', border: '1px solid var(--border-light)', fontSize: 12.5, display: 'grid', gap: 4 }}>
            <div><b>{m.site_name}</b> · {p.item?.name ?? 'Consumable'}</div>
            <div style={{ color: 'var(--text-secondary)' }}>
              {MOVEMENT_TYPE_LABELS[m.movement_type]} · {m.movement_date} ·{' '}
              <strong style={{ color: isPositive ? 'var(--ok-fg)' : 'var(--danger)' }}>
                {isPositive ? '+' : ''}{formatInventoryQtyWithPack(Number(m.quantity_delta), p.item)}
              </strong>
            </div>
            {m.reference_no && <div style={{ color: 'var(--text-secondary)' }}>Ref: {m.reference_no}</div>}
          </div>

          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            {isPairedTransfer
              ? 'This entry is part of a site-to-site transfer. Deleting it will remove BOTH the Transfer Out and Transfer In legs together so site balances stay accurate.'
              : 'Deleting this manual entry will reverse its effect on site stock balance and record the deletion in the audit log.'}
          </p>

          {err && <div role="alert" style={{ fontSize: 12.5, color: 'var(--danger)' }}>{err}</div>}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={p.onClose} disabled={busy}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => void confirmDelete()} disabled={busy}>
              {busy ? 'Deleting…' : isPairedTransfer ? 'Delete Transfer Legs' : 'Delete Entry'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
