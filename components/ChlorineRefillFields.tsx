'use client';

import {
  CHLORINATION_POINT_OPTIONS,
  CHLORINE_CHEMICALS,
  DRUM_LEVEL_UNITS,
  expectedChlorineUnit,
  formatChlorinationPointLabel,
  INITIAL_CHLORINE_REFILL_STATE,
  isDrumLevelLowerAfterRefill,
  isDualChlorinationPlantSite,
  type ChlorineAmountUnit,
  type ChlorineRefillFormState,
  type DrumLevelUnit,
} from '@/lib/chlorine-refill';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import {
  CHLORINE_REAGENT_LOCK_HINT,
  hasReagentUsed,
  MAX_REAGENT_SACHETS_PER_LOG,
} from '@/lib/chlorine-reagent';
import { Badge, ChipButton, FieldSection, FormField } from '@/components/ui';

interface ChlorineRefillFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  siteOrWell?: string | null;
}

/** Form section for the Chlorine Refilling (Dosing Drum) activity. */
export default function ChlorineRefillFields({ fields, setFields, siteOrWell }: ChlorineRefillFieldsProps) {
  const cl = { ...INITIAL_CHLORINE_REFILL_STATE, ...(fields?.chlorine ?? {}) };
  const expectedUnit = expectedChlorineUnit(cl.chemicalType);
  const showChlorinationPoint = isDualChlorinationPlantSite(siteOrWell);
  const selectedPointLabel = formatChlorinationPointLabel(cl.chlorinationPoint);
  const patch = (updates: Partial<ChlorineRefillFormState>) =>
    setFields((prev) => ({
      ...prev,
      chlorine: { ...INITIAL_CHLORINE_REFILL_STATE, ...(prev.chlorine ?? {}), ...updates },
    }));

  const numberInput = (
    label: string,
    value: string,
    onChange: (next: string) => void,
    placeholder?: string,
  ) => (
    <FormField label={label}>
      <input
        className="input"
        type="number"
        inputMode="decimal"
        step="any"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </FormField>
  );

  return (
    <FieldSection
      title="Chlorine Dosing Drum Refill"
      tone="teal"
      badge={
        showChlorinationPoint && selectedPointLabel ? (
          <Badge size="sm" tone="info">
            {selectedPointLabel}
          </Badge>
        ) : undefined
      }
    >
      {showChlorinationPoint && (
        <div className="field-subpanel">
          <span className="section-eyebrow">Chlorination point *</span>
          <div className="row-wrap" role="group" aria-label="Chlorination point">
            {CHLORINATION_POINT_OPTIONS.map((opt) => {
              const active = cl.chlorinationPoint === opt.value;
              return (
                <ChipButton
                  key={opt.value}
                  active={active}
                  tone="info"
                  onClick={() => patch({ chlorinationPoint: opt.value })}
                >
                  {active ? `✓ ${opt.shortLabel}` : opt.shortLabel}
                </ChipButton>
              );
            })}
          </div>
          <span className="text-secondary-xs">
            {cl.chlorinationPoint === 'both'
              ? 'Refilling both Raw Water and Product Water chlorination drums. Enter the combined chlorine added (or log separate entries for individual drum readings).'
              : 'Select whether chlorine was added to Raw Water Chlorination, Product Water Chlorination, or both.'}
          </span>
        </div>
      )}

      <div className="form-grid-sm">
        <FormField label="Chlorine type *">
          <select
            className="input"
            value={cl.chemicalType}
            onChange={(e) => {
              const chemical = CHLORINE_CHEMICALS.find((c) => c.name === e.target.value);
              patch({ chemicalType: e.target.value, ...(chemical ? { amountUnit: chemical.unit } : {}) });
            }}
          >
            <option value="">— Select —</option>
            {CHLORINE_CHEMICALS.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Drum level measured in">
          <select
            className="input"
            value={cl.drumLevelUnit}
            onChange={(e) => patch({ drumLevelUnit: e.target.value as DrumLevelUnit })}
          >
            {DRUM_LEVEL_UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="form-grid-sm">
        {numberInput(`Drum level before (${cl.drumLevelUnit}) *`, cl.drumLevelBefore, (v) => patch({ drumLevelBefore: v }))}
        {numberInput(`Drum level after (${cl.drumLevelUnit})`, cl.drumLevelAfter, (v) => patch({ drumLevelAfter: v }))}
      </div>
      {isDrumLevelLowerAfterRefill(cl) && (
        <div role="status" className="alert alert-warn text-xs">
          The level after refilling is lower than before. Please check both readings.
        </div>
      )}

      <div className="form-grid-sm">
        {numberInput('Chlorine added *', cl.amountAdded, (v) => patch({ amountAdded: v }))}
        <FormField label="Unit">
          <select
            className="input"
            value={cl.amountUnit}
            onChange={(e) => patch({ amountUnit: e.target.value as ChlorineAmountUnit })}
          >
            <option value="kg" disabled={expectedUnit === 'L'}>Kilograms (kg)</option>
            <option value="L" disabled={expectedUnit === 'kg'}>Liters (L)</option>
          </select>
        </FormField>
        {numberInput('Water added (L)', cl.waterAddedLiters, (v) => patch({ waterAddedLiters: v }))}
      </div>

      <div className="form-grid-sm">
        <FormField label="Cl₂ DPD Reagents Used (pcs)">
          <input
            className="input"
            type="number"
            inputMode="numeric"
            min="0"
            max={MAX_REAGENT_SACHETS_PER_LOG}
            step="1"
            placeholder="0"
            aria-label="Cl₂ DPD Reagents Used (pcs)"
            value={fields.chlorineReagentSachets}
            onChange={(e) => {
              const nextVal = e.target.value;
              const unlocked = hasReagentUsed(nextVal);
              setFields((prev) => ({
                ...prev,
                chlorineReagentSachets: nextVal,
                ...(unlocked ? {} : { chlorineResidual: '' }),
              }));
            }}
          />
        </FormField>
        <FormField label="Residual chlorine (mg/L / ppm), if tested">
          <input
            className="input"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            disabled={!hasReagentUsed(fields.chlorineReagentSachets)}
            placeholder={
              hasReagentUsed(fields.chlorineReagentSachets) ? 'e.g. 0.80' : 'Use DPD reagent first'
            }
            aria-label="Residual chlorine (mg/L / ppm), if tested"
            value={hasReagentUsed(fields.chlorineReagentSachets) ? fields.chlorineResidual : ''}
            onChange={(e) => setFields((prev) => ({ ...prev, chlorineResidual: e.target.value }))}
          />
        </FormField>
      </div>
      <div className="text-secondary-xs">
        {hasReagentUsed(fields.chlorineReagentSachets)
          ? `Residual Cl₂ unlocked — will deduct ${fields.chlorineReagentSachets.trim()} pc(s) from Chlorine DPD Reagent inventory.`
          : CHLORINE_REAGENT_LOCK_HINT}
      </div>
    </FieldSection>
  );
}
