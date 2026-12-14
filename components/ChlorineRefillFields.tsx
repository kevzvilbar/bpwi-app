'use client';

import {
  applyChlorinationPointChange,
  CHLORINATION_POINT_OPTIONS,
  CHLORINE_CHEMICALS,
  computeCombinedChlorineAdded,
  DIRECT_DOSING_TARGETS,
  DRUM_LEVEL_UNITS,
  expectedChlorineUnit,
  formatChlorinationPointLabel,
  INITIAL_CHLORINE_REFILL_STATE,
  isDrumLevelLowerAfterRefill,
  isDualChlorinationPlantSite,
  isProductDrumLevelLowerAfterRefill,
  isRawDrumLevelLowerAfterRefill,
  MANUAL_DOSING_REASONS,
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
  const isDirectManual = cl.dosingMethod === 'direct_manual';
  const expectedUnit = expectedChlorineUnit(cl.chemicalType);
  const showChlorinationPoint = !isDirectManual && isDualChlorinationPlantSite(siteOrWell);
  const isBothDrums = showChlorinationPoint && cl.chlorinationPoint === 'both';
  const selectedPointLabel = formatChlorinationPointLabel(cl.chlorinationPoint);
  const combinedTotal = isBothDrums ? computeCombinedChlorineAdded(cl) : null;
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
      title={isDirectManual ? 'Direct / Manual Chlorination (Channel / Tank)' : 'Chlorine Dosing Drum Refill'}
      tone="teal"
      badge={
        isDirectManual ? (
          <Badge size="sm" tone="warn">Direct Manual</Badge>
        ) : showChlorinationPoint && selectedPointLabel ? (
          <Badge size="sm" tone="info">
            {selectedPointLabel}
          </Badge>
        ) : undefined
      }
    >
      <div className="field-subpanel">
        <span className="section-eyebrow">Dosing method</span>
        <div className="row-wrap" role="group" aria-label="Dosing method">
          <ChipButton
            active={!isDirectManual}
            tone="info"
            onClick={() => patch({ dosingMethod: 'dosing_drum' })}
          >
            {!isDirectManual ? '✓ ' : ''}Dosing Drum Refill
          </ChipButton>
          <ChipButton
            active={isDirectManual}
            tone="warn"
            onClick={() => patch({ dosingMethod: 'direct_manual' })}
          >
            {isDirectManual ? '✓ ' : ''}Direct / Manual Dosing (Channel / Tank)
          </ChipButton>
        </div>
        <span className="text-secondary-xs">
          {isDirectManual
            ? 'For emergency bypass or shock chlorination directly into a channel or tank. Still deducts automatically from plant inventory.'
            : 'Standard dosing drum mixing and refill tracking.'}
        </span>
      </div>

      {isDirectManual ? (
        <div className="stack-sm">
          <div className="field-subpanel">
            <span className="section-eyebrow">Target Channel / Tank *</span>
            <div className="row-wrap" role="group" aria-label="Target Channel / Tank">
              {DIRECT_DOSING_TARGETS.map((target) => (
                <ChipButton
                  key={target}
                  size="sm"
                  active={cl.directTarget === target}
                  onClick={() => patch({ directTarget: target })}
                >
                  {cl.directTarget === target ? `✓ ${target}` : target}
                </ChipButton>
              ))}
            </div>
            <FormField label="Target location name *">
              <input
                className="input"
                value={cl.directTarget}
                onChange={(e) => patch({ directTarget: e.target.value })}
                placeholder="e.g. Channel Tank, Wakeboard Channel, Clarifier"
              />
            </FormField>
          </div>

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
            {numberInput('Chlorine dosed *', cl.amountAdded, (v) => patch({ amountAdded: v }), 'e.g. 2')}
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
          </div>

          <div className="field-subpanel">
            <span className="section-eyebrow">Reason / Workaround (optional)</span>
            <div className="row-wrap" role="group" aria-label="Manual dosing reason">
              {MANUAL_DOSING_REASONS.map((reason) => (
                <ChipButton
                  key={reason}
                  size="sm"
                  active={cl.manualDosingReason === reason}
                  onClick={() => patch({ manualDosingReason: reason })}
                >
                  {cl.manualDosingReason === reason ? `✓ ${reason}` : reason}
                </ChipButton>
              ))}
            </div>
            <input
              className="input"
              aria-label="Manual dosing reason details"
              value={cl.manualDosingReason}
              onChange={(e) => patch({ manualDosingReason: e.target.value })}
              placeholder="e.g. Dosing pump clogged / temporary channel chlorination…"
            />
          </div>
        </div>
      ) : (
        <>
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
                  onClick={() =>
                    setFields((prev) => ({
                      ...prev,
                      chlorine: applyChlorinationPointChange(
                        { ...INITIAL_CHLORINE_REFILL_STATE, ...(prev.chlorine ?? {}) },
                        opt.value,
                      ),
                    }))
                  }
                >
                  {active ? `✓ ${opt.shortLabel}` : opt.shortLabel}
                </ChipButton>
              );
            })}
          </div>
          <span className="text-secondary-xs">
            {isBothDrums
              ? 'Enter drum levels and chlorine added separately for Raw Water and Product Water below. Total chlorine added is calculated automatically.'
              : 'Select whether chlorine was added to Raw Water Chlorination, Product Water Chlorination, or both.'}
          </span>
        </div>
      )}

      {isBothDrums ? (
        <>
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
          <div className="form-grid-sm">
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
        </>
      ) : (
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
      )}

      {isBothDrums ? (
        <>
          <div className="field-subpanel">
            <div className="row-between-wrap">
              <span className="section-eyebrow">Raw Water Chlorination Drum</span>
              {cl.rawAmountAdded.trim() && Number(cl.rawAmountAdded) > 0 && (
                <Badge size="sm" tone="info">
                  +{cl.rawAmountAdded.trim()} {cl.amountUnit}
                </Badge>
              )}
            </div>
            <div className="form-grid-sm">
              {numberInput(
                `Raw drum level before (${cl.drumLevelUnit}) *`,
                cl.rawDrumLevelBefore,
                (v) => patch({ rawDrumLevelBefore: v }),
              )}
              {numberInput(
                `Raw drum level after (${cl.drumLevelUnit})`,
                cl.rawDrumLevelAfter,
                (v) => patch({ rawDrumLevelAfter: v }),
              )}
            </div>
            {isRawDrumLevelLowerAfterRefill(cl) && (
              <div role="status" className="alert alert-warn text-xs">
                The Raw Water drum level after refilling is lower than before. Please check both readings.
              </div>
            )}
            <div className="form-grid-sm">
              {numberInput(
                `Raw chlorine added (${cl.amountUnit}) *`,
                cl.rawAmountAdded,
                (v) => patch({ rawAmountAdded: v }),
              )}
              {numberInput(
                'Raw water added (L)',
                cl.rawWaterAddedLiters,
                (v) => patch({ rawWaterAddedLiters: v }),
              )}
            </div>
          </div>

          <div className="field-subpanel">
            <div className="row-between-wrap">
              <span className="section-eyebrow">Product Water Chlorination Drum</span>
              {cl.productAmountAdded.trim() && Number(cl.productAmountAdded) > 0 && (
                <Badge size="sm" tone="info">
                  +{cl.productAmountAdded.trim()} {cl.amountUnit}
                </Badge>
              )}
            </div>
            <div className="form-grid-sm">
              {numberInput(
                `Product drum level before (${cl.drumLevelUnit}) *`,
                cl.productDrumLevelBefore,
                (v) => patch({ productDrumLevelBefore: v }),
              )}
              {numberInput(
                `Product drum level after (${cl.drumLevelUnit})`,
                cl.productDrumLevelAfter,
                (v) => patch({ productDrumLevelAfter: v }),
              )}
            </div>
            {isProductDrumLevelLowerAfterRefill(cl) && (
              <div role="status" className="alert alert-warn text-xs">
                The Product Water drum level after refilling is lower than before. Please check both readings.
              </div>
            )}
            <div className="form-grid-sm">
              {numberInput(
                `Product chlorine added (${cl.amountUnit}) *`,
                cl.productAmountAdded,
                (v) => patch({ productAmountAdded: v }),
              )}
              {numberInput(
                'Product water added (L)',
                cl.productWaterAddedLiters,
                (v) => patch({ productWaterAddedLiters: v }),
              )}
            </div>
          </div>

          {combinedTotal !== null && combinedTotal > 0 && (
            <div role="status" className="alert alert-info text-xs">
              Total chlorine added (Raw + Product): <strong>{combinedTotal} {cl.amountUnit}</strong>
            </div>
          )}
        </>
      ) : (
        <>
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
        </>
      )}
        </>
      )}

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
