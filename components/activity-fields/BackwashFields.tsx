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

interface BackwashFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

export default function BackwashFields({ fields, setFields }: BackwashFieldsProps) {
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
    <div className="card" style={{ padding: 10, display: 'grid', gap: 10, borderColor: 'var(--violet-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 12.5, color: 'var(--violet-fg)' }}>MMF / Filter Backwash Telemetry</strong>
        {bwVol.volumeM3 !== null && (
          <span
            style={{
              background: isEstimated ? 'var(--warn-bg)' : 'var(--ok-bg)',
              color: isEstimated ? 'var(--warn-fg)' : 'var(--ok-fg)',
              padding: '2px 8px',
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 700,
            }}
          >
            {isEstimated ? 'Est. Water Used' : 'Water Used'}: {bwVol.volumeM3.toFixed(2)} m³
          </span>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Duration (mins, auto from time)
          <input
            className="input"
            type="text"
            inputMode="numeric"
            value={fields.backwashDurationMin}
            readOnly
            aria-readonly="true"
            tabIndex={-1}
            placeholder="Auto from start & end time"
            style={{ background: 'var(--surface-muted)', color: 'var(--text-secondary)', cursor: 'not-allowed' }}
          />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Pressure In — Before Backwash (PSI) *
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
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Pressure Out — Before Backwash (PSI) *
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
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Discharge Clarity
          <select
            className="input"
            value={fields.waterClarity}
            onChange={(e) => patch({ waterClarity: e.target.value as ActivityDetailFieldsState['waterClarity'] })}
          >
            <option value="Clear">Clear</option>
            <option value="Slightly Turbid">Slightly Turbid</option>
            <option value="Turbid">Turbid</option>
          </select>
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Product Turbidity — Start (NTU) *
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
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Product Turbidity — End (NTU) *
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
        </label>
      </div>

      <div
        style={{
          padding: 8,
          borderRadius: 8,
          border: '1px solid var(--border-light)',
          background: 'var(--surface-muted)',
          display: 'grid',
          gap: 8,
        }}
      >
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
          Backwash Water Volume
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {BACKWASH_VOLUME_MODE_OPTIONS.map((opt) => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className="btn btn-sm"
                onClick={() => patch({ backwashVolumeMode: opt.id as BackwashVolumeMode })}
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  background: active
                    ? opt.id === 'metered'
                      ? 'var(--ok-bg)'
                      : 'var(--warn-bg)'
                    : 'var(--surface)',
                  color: active
                    ? opt.id === 'metered'
                      ? 'var(--ok-fg)'
                      : 'var(--warn-fg)'
                    : 'var(--text)',
                  borderColor: active
                    ? opt.id === 'metered'
                      ? 'var(--ok-border)'
                      : 'var(--warn-border)'
                    : 'var(--border)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {mode === 'metered' && (
          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Meter Reading — Before Backwash (m³) *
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
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Meter Reading — After Backwash (m³) *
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
              </label>
            </div>
            {meterInvalidOrder ? (
              <span style={{ fontSize: 11.5, color: 'var(--danger)', fontWeight: 600 }}>
                After reading must be greater than Before reading.
              </span>
            ) : bwVol.formulaText ? (
              <span style={{ fontSize: 11.5, color: 'var(--ok-fg)', fontWeight: 600 }}>
                Volume Used: {bwVol.formulaText}
              </span>
            ) : null}
          </div>
        )}

        {mode === 'orifice' && (
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={{ display: 'grid', gap: 4 }}>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>Quick Pipe Size:</span>
                {BACKWASH_PIPE_BORE_PRESETS_MM.map((preset) => {
                  const selected = fields.backwashPipeDiameterMm === preset.mm;
                  return (
                    <button
                      key={preset.mm}
                      type="button"
                      className="btn btn-xs"
                      onClick={() => patch({ backwashPipeDiameterMm: preset.mm })}
                      style={{
                        fontSize: 11,
                        background: selected ? 'var(--accent)' : 'var(--surface)',
                        color: selected ? '#ffffff' : 'var(--text)',
                        borderColor: selected ? 'var(--accent)' : 'var(--border)',
                      }}
                    >
                      {preset.label} ({preset.mm}mm)
                    </button>
                  );
                })}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Backwash Pipe / Drain Diameter (mm) *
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
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Pressure During Backwash (PSI) *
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
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Discharge Coefficient (μ)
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
              </label>
            </div>
            <span style={{ fontSize: 11.5, color: bwVol.formulaText ? 'var(--warn-fg)' : 'var(--text-muted)', fontWeight: bwVol.formulaText ? 600 : 400 }}>
              {bwVol.formulaText
                ? `Est. Volume Used (Q = μ·A·√(2ΔP/ρ) × t): ${bwVol.formulaText}`
                : 'Uses the same Torricelli orifice calculation as Line Flushing with auto-calculated Backwash Duration.'}
            </span>
            {bwVol.orifice?.highPressureDropWarning && (
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Note: Measure pressure at the backwash drain/outlet side when possible — filter media headloss lowers discharge flow compared to raw inlet PSI.
              </span>
            )}
          </div>
        )}

        {mode === 'bucket_test' && (
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>Container Preset:</span>
              {BACKWASH_CONTAINER_PRESETS_L.map((preset) => {
                const selected = fields.backwashContainerLiters === preset.liters;
                return (
                  <button
                    key={preset.liters}
                    type="button"
                    className="btn btn-xs"
                    onClick={() => patch({ backwashContainerLiters: preset.liters })}
                    style={{
                      fontSize: 11,
                      background: selected ? 'var(--accent)' : 'var(--surface)',
                      color: selected ? '#ffffff' : 'var(--text)',
                      borderColor: selected ? 'var(--accent)' : 'var(--border)',
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Test Container Volume (Liters) *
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
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Time to Fill Container (seconds) *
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
              </label>
            </div>
            <span style={{ fontSize: 11.5, color: bwVol.formulaText ? 'var(--warn-fg)' : 'var(--text-muted)', fontWeight: bwVol.formulaText ? 600 : 400 }}>
              {bwVol.formulaText
                ? `Est. Volume Used: ${bwVol.formulaText}`
                : 'Time how many seconds it takes to fill a known pail/drum at the waste line; multiplied automatically by Backwash Duration.'}
            </span>
          </div>
        )}

        {mode === 'flow_rate' && (
          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 150px', gap: 8, alignItems: 'end' }}>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Backwash Flow Rate *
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
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Flow Unit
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
              </label>
            </div>
            <span style={{ fontSize: 11.5, color: bwVol.formulaText ? 'var(--warn-fg)' : 'var(--text-muted)', fontWeight: bwVol.formulaText ? 600 : 400 }}>
              {bwVol.formulaText
                ? `Est. Volume Used: ${bwVol.formulaText}`
                : 'Auto-calculated from Flow Rate × Backwash Duration (mins).'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
