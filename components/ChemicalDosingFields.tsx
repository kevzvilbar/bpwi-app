'use client';

import type React from 'react';
import { useEffect, useState } from 'react';
import { recentDoses, type DoseHistory } from '@/lib/browser/chemical-history';
import { checkUnusualDose } from '@/lib/reading-guard';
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
  editingId?: string;
  site?: string;
}

function previewKgSummary(amountRaw: string | null | undefined, unit: PolymerDosingUnit): string | null {
  const trimmed = (amountRaw ?? '').trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return null;
  return `Total deducted: ${formatKgWithSacks(convertChemicalToKg(num, unit))}`;
}

/** Form section for logging Poly Aluminum Chloride (PAC) & Polymer (Cationic) dosing at Pavia Plant. */
export default function ChemicalDosingFields({ fields, setFields, editingId, site = '' }: ChemicalDosingFieldsProps) {
  const cd = { ...INITIAL_CHEMICAL_DOSING_STATE, ...(fields?.chemicalDosing ?? {}) };
  const patch = (updates: Partial<ChemicalDosingFormState>) =>
    setFields((prev) => ({
      ...prev,
      chemicalDosing: {
        ...(prev.chemicalDosing ?? INITIAL_CHEMICAL_DOSING_STATE),
        // A changed amount or unit needs a fresh confirmation.
        ...('unusualReason' in updates ? {} : { unusualReason: '' }),
        ...updates,
      },
    }));

  const [history, setHistory] = useState<DoseHistory>({ pac: [], polymer: [] });
  useEffect(() => {
    let live = true;
    void recentDoses(site, editingId).then((h) => { if (live) setHistory(h); });
    return () => { live = false; };
  }, [site, editingId]);
  const unusual = ([
    ['PAC', cd.pacAmount, cd.pacUnit, history.pac],
    ['Polymer', cd.polymerAmount, cd.polymerUnit, history.polymer],
  ] as const).flatMap(([label, amount, unit, past]) => {
    const kg = convertChemicalToKg(Number(amount), unit);
    const flag = checkUnusualDose(past, kg);
    return flag ? [{ label, kg, typical: flag.typical }] : [];
  });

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
      {unusual.length > 0 && <>
        <div role="alert" className="text-danger-sm">
          <strong>Check the amount and unit.</strong>
          {unusual.map((u) => <div key={u.label}>{u.label}: {u.kg} kg, usually about {u.typical} kg per entry.</div>)}
        </div>
        <FormField label="If the amount is correct, give the reason">
          <input className="input" required pattern=".*\S.*" maxLength={200} value={cd.unusualReason ?? ''}
            placeholder="e.g. high raw turbidity" onChange={(e) => patch({ unusualReason: e.target.value })} />
        </FormField>
      </>}
    </FieldSection>
  );
}
