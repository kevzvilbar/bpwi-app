'use client';

import type React from 'react';
import { useMemo } from 'react';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { normalizeSiteToken } from '@/lib/chemical-dosing';
import {
  convertTransferQtyToBase,
  getTransferItemSpec,
  INITIAL_STOCK_TRANSFER_STATE,
  STOCK_TRANSFER_ITEMS,
  type StockTransferFormState,
  type StockTransferItemCode,
  type StockTransferLineState,
} from '@/lib/stock-transfer';
import { Badge, ChipButton, FieldSection, FormField } from '@/components/ui';

interface StockTransferFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  siteOrWell?: string;
  savedSiteNames?: string[];
}

const DEFAULT_PLANT_DEST_CANDIDATES = ['Pavia Plant', 'Wakeboard Plant'] as const;

function formatBasePreview(qtyRaw: string, itemCode: StockTransferItemCode, packUnit: string): string | null {
  const num = Number((qtyRaw ?? '').trim());
  const spec = getTransferItemSpec(itemCode);
  if (!spec || !Number.isFinite(num) || num <= 0) return null;
  const baseQty = convertTransferQtyToBase(num, itemCode, packUnit);
  const rounded = Number.isInteger(baseQty) ? String(baseQty) : baseQty.toFixed(3).replace(/\.?0+$/, '');
  return `Total: ${rounded} ${spec.baseUnit}`;
}

/** Form section for transferring Chlorine, PAC, Polymer, and Bag Filters from one site to another. */
export default function StockTransferFields({
  fields,
  setFields,
  siteOrWell,
  savedSiteNames = [],
}: StockTransferFieldsProps) {
  const st = { ...INITIAL_STOCK_TRANSFER_STATE, ...(fields?.stockTransfer ?? {}) };
  const lines = st.items?.length ? st.items : INITIAL_STOCK_TRANSFER_STATE.items;
  const srcClean = (siteOrWell ?? '').trim();
  const srcToken = normalizeSiteToken(srcClean);

  const destOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const candidate of [...DEFAULT_PLANT_DEST_CANDIDATES, ...savedSiteNames]) {
      const clean = candidate.trim();
      if (!clean) continue;
      const tok = normalizeSiteToken(clean);
      if (srcToken && tok === srcToken) continue;
      if (seen.has(tok)) continue;
      seen.add(tok);
      out.push(clean);
    }
    return out;
  }, [savedSiteNames, srcToken]);

  const quickChips = useMemo(
    () =>
      destOptions.filter((name) => {
        const tok = normalizeSiteToken(name);
        return tok === 'pavia plant' || tok === 'wakeboard plant' || tok.includes('plant');
      }).slice(0, 4),
    [destOptions],
  );

  const patch = (updates: Partial<StockTransferFormState>) =>
    setFields((prev) => ({
      ...prev,
      stockTransfer: { ...INITIAL_STOCK_TRANSFER_STATE, ...(prev.stockTransfer ?? {}), ...updates },
    }));

  const updateLine = (idx: number, updates: Partial<StockTransferLineState>) => {
    const next = lines.map((line, i) => (i === idx ? { ...line, ...updates } : line));
    patch({ items: next });
  };

  const addLine = () => {
    const used = new Set(lines.map((l) => l.itemCode));
    const nextSpec = STOCK_TRANSFER_ITEMS.find((s) => !used.has(s.code)) ?? STOCK_TRANSFER_ITEMS[0];
    patch({
      items: [...lines, { itemCode: nextSpec.code, quantity: '', packUnit: nextSpec.baseUnit }],
    });
  };

  const removeLine = (idx: number) => {
    if (lines.length <= 1) return;
    patch({ items: lines.filter((_, i) => i !== idx) });
  };

  return (
    <FieldSection
      title="Chemical & Stock Transfer (Site → Site)"
      tone="info"
      badge={<Badge tone="info" size="sm">Auto-syncs both sites</Badge>}
    >
      <div className="text-secondary-xs">
        Deducts stock from <strong>{srcClean || 'Source Site (pick Site / Well above)'}</strong> and adds to Destination Site upon saving. Transfers do not inflate daily plant chemical dosing costs.
      </div>

      <FormField label="Destination Site (To) *">
        <select
          className="input"
          aria-label="Destination Site (To)"
          value={st.destinationSite}
          onChange={(e) => patch({ destinationSite: e.target.value })}
        >
          <option value="">— Select destination site —</option>
          {st.destinationSite.trim() &&
            !destOptions.some(
              (s) => normalizeSiteToken(s) === normalizeSiteToken(st.destinationSite),
            ) && (
              <option value={st.destinationSite}>{st.destinationSite} (legacy)</option>
            )}
          {destOptions.map((site) => (
            <option key={site} value={site}>
              {site}
            </option>
          ))}
        </select>
      </FormField>

      {quickChips.length > 0 && (
        <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
          <span className="text-secondary-xs">Quick pick destination:</span>
          {quickChips.map((site) => (
            <ChipButton
              key={site}
              size="xs"
              tone="accent"
              active={normalizeSiteToken(st.destinationSite) === normalizeSiteToken(site)}
              onClick={() => patch({ destinationSite: site })}
            >
              → {site}
            </ChipButton>
          ))}
        </div>
      )}

      <div className="stack-xs">
        <div className="row-between-wrap">
          <strong className="text-sm">Transferred Consumables</strong>
          <button type="button" className="btn btn-sm" onClick={addLine}>
            + Add Item
          </button>
        </div>

        {lines.map((line, idx) => {
          const spec = getTransferItemSpec(line.itemCode) ?? STOCK_TRANSFER_ITEMS[0];
          const preview = formatBasePreview(line.quantity, spec.code, line.packUnit);
          return (
            <div key={`${idx}-${spec.code}`} className="field-subpanel stack-xs">
              <div className="row-between-wrap">
                <span className="text-xs font-bold">Item #{idx + 1}</span>
                <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                  {preview && <Badge tone="ok" size="sm">{preview}</Badge>}
                  {lines.length > 1 && (
                    <button type="button" className="btn-link text-xs" onClick={() => removeLine(idx)}>
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="form-grid-sm">
                <FormField label="Consumable">
                  <select
                    className="input"
                    aria-label={`Transfer Item ${idx + 1}`}
                    value={spec.code}
                    onChange={(e) => {
                      const nextCode = e.target.value as StockTransferItemCode;
                      const nextSpec = getTransferItemSpec(nextCode) ?? STOCK_TRANSFER_ITEMS[0];
                      updateLine(idx, {
                        itemCode: nextSpec.code,
                        packUnit: nextSpec.baseUnit,
                      });
                    }}
                  >
                    {STOCK_TRANSFER_ITEMS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField label="Quantity">
                  <input
                    className="input"
                    aria-label={`Transfer Quantity ${idx + 1}`}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder="e.g. 2"
                    value={line.quantity}
                    onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                  />
                </FormField>

                <FormField label="Pack / Unit">
                  <select
                    className="input"
                    aria-label={`Transfer Unit ${idx + 1}`}
                    value={line.packUnit}
                    onChange={(e) => updateLine(idx, { packUnit: e.target.value })}
                  >
                    {spec.packOptions.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {pack.label}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
            </div>
          );
        })}
      </div>

      <div className="form-grid-sm">
        <FormField label="Vehicle / Plate # (optional)">
          <input
            className="input"
            aria-label="Vehicle / Plate #"
            placeholder="e.g. Service Pick-up / ABC-1234"
            value={st.vehicleOrPlate}
            onChange={(e) => patch({ vehicleOrPlate: e.target.value })}
          />
        </FormField>
        <FormField label="Driver / Courier (optional)">
          <input
            className="input"
            aria-label="Driver / Courier"
            placeholder="Name of transporter"
            value={st.driverOrCourier}
            onChange={(e) => patch({ driverOrCourier: e.target.value })}
          />
        </FormField>
        <FormField label="DR / Transfer Slip # (optional)">
          <input
            className="input"
            aria-label="DR / Transfer Slip #"
            placeholder="e.g. XFER-2026-01"
            value={st.referenceNo}
            onChange={(e) => patch({ referenceNo: e.target.value })}
          />
        </FormField>
      </div>
    </FieldSection>
  );
}
