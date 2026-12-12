'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import {
  appendCorrectionNote,
  formatInventoryQty,
  formatInventoryQtyWithPack,
  isPairedManualTransfer,
  MOVEMENT_TYPE_LABELS,
  normalizeInventorySiteKey,
  roundQty3,
  type ConsumableItemRow,
  type ConsumableMovementRow,
} from '@/lib/inventory';
import {
  deleteManualConsumableMovement,
  updateManualConsumableMovement,
} from '@/lib/inventory-api';
import { convertTransferQtyToBase, getTransferPackOptions } from '@/lib/stock-transfer';
import { DatePickerButton } from '@/components/ui';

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
    const { updated, error } = await updateManualConsumableMovement(supabaseBrowser, m.id, {
      item_id: selectedItem.id,
      site_name: cleanSite,
      movement_type: movementType,
      quantity_delta: nextDelta,
      movement_date: movementDate,
      reference_no: referenceNo.trim() || null,
      notes: appendCorrectionNote(notes, correctionReason),
    });
    setBusy(false);
    if (error || !updated) {
      setErr(error ?? 'Unable to update this entry (it may have been deleted or locked).');
      return;
    }
    p.onSaved(m, updated);
    p.onClose();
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
              <DatePickerButton
                value={movementDate}
                ariaLabel="Edit Movement Date"
                showYear
                onChange={setMovementDate}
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
    const { deletedRows, error } = await deleteManualConsumableMovement(supabaseBrowser, {
      id: m.id,
      transferGroupId: m.transfer_group_id,
      isPairedTransfer,
    });
    setBusy(false);
    if (error) {
      setErr(error);
      return;
    }
    p.onDeleted(deletedRows);
    p.onClose();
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
