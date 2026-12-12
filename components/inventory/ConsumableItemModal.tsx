'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import {
  CONSUMABLE_CATEGORY_LABELS,
  CONSUMABLE_UNIT_OPTIONS,
  roundQty3,
  type ConsumableCategory,
  type ConsumableItemRow,
} from '@/lib/inventory';
import { saveConsumableItem } from '@/lib/inventory-api';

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
    const roundedCost = Math.round(numUnitCost * 10000) / 10000;
    const { data, error } = await saveConsumableItem(supabaseBrowser, {
      orgId: p.orgId,
      editingId: p.editing?.id ?? null,
      name: cleanName,
      category,
      unit: cleanUnit,
      lowStockThreshold: roundQty3(numThreshold),
      unitCost: roundedCost,
    });
    setBusy(false);
    if (error || !data) {
      setErr(error ?? 'Failed to save consumable item');
      return;
    }
    p.onSaved(data, Boolean(p.editing));
    p.onClose();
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
