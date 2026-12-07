'use client';

import type React from 'react';
import {
  BAG_FILTER_MICRONS,
  formatBagFilterMicronLabel,
  INITIAL_BAG_FILTER_STATE,
  PAVIA_BAG_FILTER_HOUSING_GROUPS,
  type BagFilterFormState,
  type BagFilterMicron,
} from '@/lib/bag-filter';
import { isPaviaPlantSite } from '@/lib/chemical-dosing';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { Badge, ChipButton, FieldSection, FormField } from '@/components/ui';

interface BagFilterFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  siteOrWell?: string | null;
}

function posWholeNum(raw: string): number | null {
  const t = raw.trim();
  if (!t || !/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Form section for logging Bag Filter replacements (New vs Washed/Recycled) at Pavia Plant or Wells. */
export default function BagFilterFields({ fields, setFields, siteOrWell }: BagFilterFieldsProps) {
  const bf = { ...INITIAL_BAG_FILTER_STATE, ...(fields?.bagFilter ?? {}) };
  const isPavia = isPaviaPlantSite(siteOrWell);

  const patch = (updates: Partial<BagFilterFormState>) =>
    setFields((prev) => ({
      ...prev,
      bagFilter: { ...INITIAL_BAG_FILTER_STATE, ...(prev.bagFilter ?? {}), ...updates },
    }));

  const toggleHousing = (tag: string) => {
    const current = bf.housings ?? [];
    const exists = current.includes(tag);
    patch({
      housings: exists ? current.filter((h) => h !== tag) : [...current, tag],
    });
  };

  const newQty = posWholeNum(bf.newCount);
  const washedQty = posWholeNum(bf.washedCount);
  const washedReturnedQty = posWholeNum(bf.washedReturnedCount);

  return (
    <FieldSection
      title="Bag Filter Replacement & Washing"
      tone="info"
      badge={<Badge tone="info" size="sm">{bf.micronRating} µm</Badge>}
    >
      <div className="text-secondary-xs">
        Pavia Plant uses <strong>5 µm</strong> (BF1–BF12); Deep Wells use <strong>50 / 100 / 150 µm</strong>.{' '}
        <strong>New</strong> deducts new stock and adds cost; <strong>Washed Installed</strong> deducts ready washed stock at{' '}
        <strong>₱0</strong>; <strong>Dirty Filters Washed &amp; Restocked</strong> adds cleaned bags back into ready washed stock at{' '}
        <strong>₱0</strong> (can be logged on its own).
      </div>

      <FormField label="Bag Filter Micron Rating *">
        <select
          className="input"
          aria-label="Bag filter micron rating"
          value={bf.micronRating}
          onChange={(e) => patch({ micronRating: e.target.value as BagFilterMicron })}
        >
          {BAG_FILTER_MICRONS.map((m) => (
            <option key={m} value={m}>
              {formatBagFilterMicronLabel(m)}
            </option>
          ))}
        </select>
      </FormField>

      <div className="form-grid-sm">
        <div className="field-subpanel">
          <div className="row-between-wrap">
            <strong className="text-sm">New Bag Filters Installed</strong>
            {newQty !== null && <Badge tone="warn" size="sm">-{newQty} pcs new stock</Badge>}
          </div>
          <FormField label="New qty (pcs)">
            <input
              className="input"
              aria-label="New bag filters qty"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              placeholder="e.g. 2 (or 0 if washed / washing only)"
              value={bf.newCount}
              onChange={(e) => patch({ newCount: e.target.value })}
            />
          </FormField>
        </div>

        <div className="field-subpanel">
          <div className="row-between-wrap">
            <strong className="text-sm">Washed / Recycled Installed</strong>
            {washedQty !== null && <Badge tone="info" size="sm">-{washedQty} pcs washed · ₱0</Badge>}
          </div>
          <FormField label="Washed / recycled qty (pcs)">
            <input
              className="input"
              aria-label="Washed bag filters qty"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              placeholder="e.g. 4"
              value={bf.washedCount}
              onChange={(e) => patch({ washedCount: e.target.value })}
            />
          </FormField>
        </div>
      </div>

      <div className="form-grid-sm">
        <div className="field-subpanel">
          <div className="row-between-wrap">
            <strong className="text-sm">Dirty Filters Washed &amp; Restocked</strong>
            {washedReturnedQty !== null && <Badge tone="ok" size="sm">+{washedReturnedQty} pcs washed stock</Badge>}
          </div>
          <FormField label="Washed & returned to stock (pcs)">
            <input
              className="input"
              aria-label="Dirty bag filters washed and restocked qty"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              placeholder="e.g. 6 (restocks ready washed)"
              value={bf.washedReturnedCount}
              onChange={(e) => patch({ washedReturnedCount: e.target.value })}
            />
          </FormField>
        </div>

        <div className="field-subpanel">
          <FormField label="Retired / Damaged Bags (optional)">
            <input
              className="input"
              aria-label="Retired bag filters qty"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              placeholder="e.g. 1"
              value={bf.discardedCount}
              onChange={(e) => patch({ discardedCount: e.target.value })}
            />
          </FormField>
          <FormField label={isPavia ? 'Housing / Wash Note (optional)' : 'Well Housing / Unit Tag (optional)'}>
            <input
              className="input"
              aria-label="Filter housing note"
              type="text"
              placeholder={isPavia ? 'e.g. High DP on MMF 3, washed standby set' : 'e.g. Housing A & B'}
              value={bf.housingNote}
              onChange={(e) => patch({ housingNote: e.target.value })}
            />
          </FormField>
        </div>
      </div>

      {isPavia && (
        <div className="stack-xs">
          <span className="text-xs font-bold">
            Pavia Plant Filter Housings Replaced ({(bf.housings ?? []).length} selected — optional if washing only)
          </span>
          <div className="stack-xs">
            {PAVIA_BAG_FILTER_HOUSING_GROUPS.map((grp) => (
              <div key={grp.unitLabel} className="row-wrap" style={{ alignItems: 'center', gap: 6 }}>
                <span className="text-secondary-xs" style={{ minWidth: 48, fontWeight: 700 }}>
                  {grp.unitLabel}:
                </span>
                {grp.housings.map((tag) => {
                  const selected = (bf.housings ?? []).includes(tag);
                  return (
                    <ChipButton
                      key={tag}
                      size="xs"
                      active={selected}
                      tone="accent"
                      onClick={() => toggleHousing(tag)}
                    >
                      {selected ? '✓ ' : ''}
                      {tag}
                    </ChipButton>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </FieldSection>
  );
}
