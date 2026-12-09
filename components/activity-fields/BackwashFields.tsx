'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import {
  BACKWASH_CONTAINER_PRESETS_L,
  BACKWASH_DISCHARGE_COEFF_PRESETS,
  BACKWASH_FLOW_UNIT_OPTIONS,
  BACKWASH_PIPE_BORE_PRESETS_MM,
  BACKWASH_VOLUME_MODE_OPTIONS,
  computeBackwashVolume,
  isEstimatedBackwashMode,
  type BackwashFlowUnit,
  type BackwashVolumeMode,
} from '@/lib/backwash-volume';
import { backwashUnitOptionsForSite, parseBackwashUnits, serializeBackwashUnits } from '@/lib/backwash-units';
import { Badge, ChipButton, FieldSection, FormField } from '@/components/ui';

interface BackwashFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  siteOrWell?: string;
}

export default function BackwashFields({ fields, setFields, siteOrWell }: BackwashFieldsProps) {
  const unitOptions = backwashUnitOptionsForSite(siteOrWell);
  const selectedUnits = parseBackwashUnits(fields.filterUnit);
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  const bwVol = computeBackwashVolume({
    mode: fields.backwashVolumeMode,
    meterBefore: fields.backwashMeterBefore,
    meterAfter: fields.backwashMeterAfter,
    pipeDiameterMm: fields.backwashPipeDiameterMm,
    orificePressurePsi: fields.backwashOrificePressurePsi,
    dischargeCoeff: fields.backwashDischargeCoeff,
    containerLiters: fields.backwashContainerLiters,
    fillSeconds: fields.backwashFillSeconds,
    flowRate: fields.backwashFlowRate,
    flowUnit: fields.backwashFlowUnit,
    durationMin: fields.backwashDurationMin,
  });
  const mode = fields.backwashVolumeMode;
  const isEstimated = isEstimatedBackwashMode(mode);
  const meterInvalidOrder =
    mode === 'metered' &&
    bwVol.meterBefore !== null &&
    bwVol.meterAfter !== null &&
    bwVol.meterAfter <= bwVol.meterBefore;

  return (
    <FieldSection
      title="MMF / Filter Backwash Telemetry"
      tone="violet"
      badge={
        bwVol.volumeM3 !== null ? (
          <Badge size="sm" tone={isEstimated ? 'warn' : 'ok'}>
            {isEstimated ? 'Est. Water Used' : 'Water Used'}: {bwVol.volumeM3.toFixed(2)} m³
          </Badge>
        ) : undefined
      }
    >
      {unitOptions && (
        <div className="field-subpanel">
          <span className="section-eyebrow">
            {unitOptions.noun === 'MMF' ? 'MMFs backwashed' : 'Zeomedia filters backwashed'} *
          </span>
          <div className="row-wrap" role="group" aria-label={`${unitOptions.noun}s backwashed`}>
            {unitOptions.units.map((unit) => {
              const active = selectedUnits.includes(unit);
              return (
                <ChipButton
                  key={unit}
                  active={active}
                  tone="violet"
                  onClick={() =>
                    patch({
                      filterUnit: serializeBackwashUnits(
                        active ? selectedUnits.filter((u) => u !== unit) : [...selectedUnits, unit],
                      ),
                    })
                  }
                >
                  {active ? `✓ ${unit}` : unit}
                </ChipButton>
              );
            })}
          </div>
          <span className="text-secondary-xs">
            Tick every {unitOptions.noun} you backwashed in this run. Water used is shared across the ticked units.
          </span>
        </div>
      )}
      <div className="form-grid-sm">
        <FormField label="Duration (mins, auto from time)">
          <input
            className="input input-readonly"
            type="text"
            inputMode="numeric"
            value={fields.backwashDurationMin}
            readOnly
            aria-readonly="true"
            tabIndex={-1}
            placeholder="Auto from start & end time"
          />
        </FormField>
        <FormField label="Pressure In — Before Backwash (PSI) *">
          <input
            className="input"
            type="number"
            step="0.1"
            min="0"
            required
            placeholder="e.g. 35"
            value={fields.backwashPressureInPsi}
            onChange={(e) => patch({ backwashPressureInPsi: e.target.value })}
          />
        </FormField>
        <FormField label="Pressure Out — Before Backwash (PSI) *">
          <input
            className="input"
            type="number"
            step="0.1"
            min="0"
            required
            placeholder="e.g. 22"
            value={fields.backwashPressureOutPsi}
            onChange={(e) => patch({ backwashPressureOutPsi: e.target.value })}
          />
        </FormField>
        <FormField label="Discharge Clarity">
          <select
            className="input"
            value={fields.waterClarity}
            onChange={(e) => patch({ waterClarity: e.target.value as ActivityDetailFieldsState['waterClarity'] })}
          >
            <option value="Clear">Clear</option>
            <option value="Slightly Turbid">Slightly Turbid</option>
            <option value="Turbid">Turbid</option>
          </select>
        </FormField>
        <FormField label="Product Turbidity — Start (NTU) *">
          <input
            className="input"
            type="number"
            step="0.01"
            min="0"
            required
            placeholder="e.g. 1.25"
            value={fields.productTurbidityStartNtu}
            onChange={(e) => patch({ productTurbidityStartNtu: e.target.value })}
          />
        </FormField>
        <FormField label="Product Turbidity — End (NTU) *">
          <input
            className="input"
            type="number"
            step="0.01"
            min="0"
            required
            placeholder="e.g. 0.45"
            value={fields.productTurbidityEndNtu}
            onChange={(e) => patch({ productTurbidityEndNtu: e.target.value })}
          />
        </FormField>
      </div>

      <div className="field-subpanel">
        <span className="section-eyebrow">Backwash Water Volume</span>
        <div className="row-wrap">
          {BACKWASH_VOLUME_MODE_OPTIONS.map((opt) => (
            <ChipButton
              key={opt.id}
              active={mode === opt.id}
              tone={opt.id === 'metered' ? 'ok' : 'warn'}
              onClick={() => patch({ backwashVolumeMode: opt.id as BackwashVolumeMode })}
            >
              {opt.label}
            </ChipButton>
          ))}
        </div>

        {mode === 'metered' && (
          <div className="stack-xs">
            <div className="form-grid-sm">
              <FormField label="Meter Reading — Before Backwash (m³) *">
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="e.g. 1050.20"
                  value={fields.backwashMeterBefore}
                  onChange={(e) => patch({ backwashMeterBefore: e.target.value })}
                />
              </FormField>
              <FormField label="Meter Reading — After Backwash (m³) *">
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="e.g. 1068.70"
                  value={fields.backwashMeterAfter}
                  onChange={(e) => patch({ backwashMeterAfter: e.target.value })}
                />
              </FormField>
            </div>
            {meterInvalidOrder ? (
              <span className="field-error">After reading must be greater than Before reading.</span>
            ) : bwVol.formulaText ? (
              <span className="text-ok-sm font-bold">Volume Used: {bwVol.formulaText}</span>
            ) : null}
          </div>
        )}

        {mode === 'orifice' && (
          <div className="stack-sm">
            <div className="row-wrap">
              <span className="text-secondary-xs font-bold">Quick Pipe Size:</span>
              {BACKWASH_PIPE_BORE_PRESETS_MM.map((preset) => (
                <ChipButton
                  key={preset.mm}
                  size="xs"
                  active={fields.backwashPipeDiameterMm === preset.mm}
                  tone="accent"
                  onClick={() => patch({ backwashPipeDiameterMm: preset.mm })}
                >
                  {preset.label} ({preset.mm}mm)
                </ChipButton>
              ))}
            </div>
            <div className="form-grid-sm">
              <FormField label="Backwash Pipe / Drain Diameter (mm) *">
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  placeholder="e.g. 50"
                  value={fields.backwashPipeDiameterMm}
                  onChange={(e) => patch({ backwashPipeDiameterMm: e.target.value })}
                />
              </FormField>
              <FormField label="Pressure During Backwash (PSI) *">
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  placeholder="e.g. 15"
                  value={fields.backwashOrificePressurePsi}
                  onChange={(e) => patch({ backwashOrificePressurePsi: e.target.value })}
                />
              </FormField>
              <FormField label="Discharge Coefficient (μ)">
                <select
                  className="input"
                  value={fields.backwashDischargeCoeff}
                  onChange={(e) => patch({ backwashDischargeCoeff: e.target.value })}
                >
                  {BACKWASH_DISCHARGE_COEFF_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <span className="field-hint font-bold" style={bwVol.formulaText ? { color: 'var(--warn-fg)' } : undefined}>
              {bwVol.formulaText
                ? `Est. Volume Used (Q = μ·A·√(2ΔP/ρ) × t): ${bwVol.formulaText}`
                : 'Uses the same Torricelli orifice calculation as Line Flushing with auto-calculated Backwash Duration.'}
            </span>
            {bwVol.orifice?.highPressureDropWarning && (
              <span className="text-secondary-xs">
                Note: Measure pressure at the backwash drain/outlet side when possible — filter media headloss lowers discharge flow compared to raw inlet PSI.
              </span>
            )}
          </div>
        )}

        {mode === 'bucket_test' && (
          <div className="stack-sm">
            <div className="row-wrap">
              <span className="text-secondary-xs font-bold">Container Preset:</span>
              {BACKWASH_CONTAINER_PRESETS_L.map((preset) => (
                <ChipButton
                  key={preset.liters}
                  size="xs"
                  active={fields.backwashContainerLiters === preset.liters}
                  tone="accent"
                  onClick={() => patch({ backwashContainerLiters: preset.liters })}
                >
                  {preset.label}
                </ChipButton>
              ))}
            </div>
            <div className="form-grid-sm">
              <FormField label="Test Container Volume (Liters) *">
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  placeholder="e.g. 20"
                  value={fields.backwashContainerLiters}
                  onChange={(e) => patch({ backwashContainerLiters: e.target.value })}
                />
              </FormField>
              <FormField label="Time to Fill Container (seconds) *">
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  placeholder="e.g. 12"
                  value={fields.backwashFillSeconds}
                  onChange={(e) => patch({ backwashFillSeconds: e.target.value })}
                />
              </FormField>
            </div>
            <span className="field-hint font-bold" style={bwVol.formulaText ? { color: 'var(--warn-fg)' } : undefined}>
              {bwVol.formulaText
                ? `Est. Volume Used: ${bwVol.formulaText}`
                : 'Time how many seconds it takes to fill a known pail/drum at the waste line; multiplied automatically by Backwash Duration.'}
            </span>
          </div>
        )}

        {mode === 'flow_rate' && (
          <div className="stack-xs">
            <div className="form-grid-flow">
              <FormField label="Backwash Flow Rate *">
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="e.g. 5"
                  value={fields.backwashFlowRate}
                  onChange={(e) => patch({ backwashFlowRate: e.target.value })}
                />
              </FormField>
              <FormField label="Flow Unit">
                <select
                  className="input"
                  value={fields.backwashFlowUnit}
                  onChange={(e) => patch({ backwashFlowUnit: e.target.value as BackwashFlowUnit })}
                >
                  {BACKWASH_FLOW_UNIT_OPTIONS.map((u) => (
                    <option key={u.value} value={u.value}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <span className="field-hint font-bold" style={bwVol.formulaText ? { color: 'var(--warn-fg)' } : undefined}>
              {bwVol.formulaText
                ? `Est. Volume Used: ${bwVol.formulaText}`
                : 'Auto-calculated from Flow Rate × Backwash Duration (mins).'}
            </span>
          </div>
        )}
      </div>
    </FieldSection>
  );
}
