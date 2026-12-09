'use client';

import type React from 'react';
import {
  convertChemicalToKg,
  formatKgWithSacks,
  INITIAL_CHEMICAL_DOSING_STATE,
  type ChemicalDosingFormState,
  type ChemicalDosingUnit,
  type PolymerDosingUnit,
} from '@/lib/chemical-dosing';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { Badge, FieldSection, FormField } from '@/components/ui';

interface ChemicalDosingFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

function previewKgSummary(amountRaw: string | null | undefined, unit: PolymerDosingUnit): string | null {
  const trimmed = (amountRaw ?? '').trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return null;
  return `Total deducted: ${formatKgWithSacks(convertChemicalToKg(num, unit))}`;
}

/** Form section for logging Poly Aluminum Chloride (PAC) & Polymer (Cationic) dosing at Pavia Plant. */
export default function ChemicalDosingFields({ fields, setFields }: ChemicalDosingFieldsProps) {
  const cd = { ...INITIAL_CHEMICAL_DOSING_STATE, ...(fields?.chemicalDosing ?? {}) };
  const patch = (updates: Partial<ChemicalDosingFormState>) =>
    setFields((prev) => ({
      ...prev,
      chemicalDosing: { ...(prev.chemicalDosing ?? INITIAL_CHEMICAL_DOSING_STATE), ...updates },
    }));

  const pacPreview = previewKgSummary(cd.pacAmount, cd.pacUnit);
  const polymerPreview = previewKgSummary(cd.polymerAmount, cd.polymerUnit);

  return (
    <FieldSection
      title="PAC & Polymer Dosing — Pavia Plant"
      tone="info"
      badge={<Badge tone="info" size="sm">1 sack/bag = 25 kg</Badge>}
    >
      <div className="text-secondary-xs">
        Pavia Plant only · 1 sack/bag = 25 kg · Automatically deducts from Pavia Plant consumables inventory. Enter PAC, Polymer (Cationic), or both.
      </div>

      <div className="field-subpanel">
        <div className="row-between-wrap">
          <strong className="text-sm">Poly Aluminum Chloride (PAC)</strong>
          {pacPreview && <Badge tone="ok" size="sm">{pacPreview}</Badge>}
        </div>
        <div className="form-grid-sm">
          <FormField label="PAC used">
            <input
              className="input"
              aria-label="PAC amount"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder={cd.pacUnit === 'sacks' ? 'e.g. 2' : 'e.g. 50'}
              value={cd.pacAmount}
              onChange={(e) => patch({ pacAmount: e.target.value })}
            />
          </FormField>
          <FormField label="PAC unit">
            <select
              className="input"
              aria-label="PAC unit"
              value={cd.pacUnit}
              onChange={(e) => patch({ pacUnit: e.target.value as ChemicalDosingUnit })}
            >
              <option value="sacks">Sacks / Bags (25 kg each)</option>
              <option value="kg">Kilograms (kg)</option>
            </select>
          </FormField>
        </div>
      </div>

      <div className="field-subpanel">
        <div className="row-between-wrap">
          <strong className="text-sm">Polymer (Cationic)</strong>
          {polymerPreview && <Badge tone="ok" size="sm">{polymerPreview}</Badge>}
        </div>
        <div className="form-grid-sm">
          <FormField label="Polymer (Cationic) used">
            <input
              className="input"
              aria-label="Polymer (Cationic) amount"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder={cd.polymerUnit === 'sacks' ? 'e.g. 1' : cd.polymerUnit === 'g' ? 'e.g. 500' : 'e.g. 25'}
              value={cd.polymerAmount}
              onChange={(e) => patch({ polymerAmount: e.target.value })}
            />
          </FormField>
          <FormField label="Polymer (Cationic) unit">
            <select
              className="input"
              aria-label="Polymer (Cationic) unit"
              value={cd.polymerUnit}
              onChange={(e) => patch({ polymerUnit: e.target.value as PolymerDosingUnit })}
            >
              <option value="sacks">Sacks / Bags (25 kg each)</option>
              <option value="kg">Kilograms (kg)</option>
              <option value="g">Grams (g)</option>
            </select>
          </FormField>
        </div>
      </div>
    </FieldSection>
  );
}
