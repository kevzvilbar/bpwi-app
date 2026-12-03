'use client';

import { useState } from 'react';
import {
  FLUSHING_BORE_PRESETS_MM,
  FLUSHING_DISCHARGE_COEFF_PRESETS,
  FLUSHING_METER_STATUS_OPTIONS,
  computeFlushingVolume,
  type FlushingMeterStatus,
} from '@/lib/flushing-volume';
import { DEFAULT_DISCHARGE_COEFF, calcLeakDurationMinutesFromTimes } from '@/lib/leak-volume-loss';
import type { ActivityDetailFieldsState, BlowOffItem } from '@/lib/activity-logger-details';
import { Badge, ChipButton, FieldSection, FormField } from '@/components/ui';

interface FlushingFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

/**
 * Line Flushing & Blow-Off form component.
 * Supports Mother Meter readings (`Final - Initial`) as well as per-blow-off Torricelli
 * orifice volume calculation when the mother meter is unreadable/defective or absent.
 */
export default function FlushingFields({ fields, setFields }: FlushingFieldsProps) {
  const presetMus = new Set(FLUSHING_DISCHARGE_COEFF_PRESETS.map((p) => p.value));
  const [customMuRows, setCustomMuRows] = useState<Record<number, boolean>>({});

  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  const patchBlowOff = (idx: number, updates: Partial<BlowOffItem>) =>
    setFields((prev) => ({
      ...prev,
      blowOffs: prev.blowOffs.map((x, i) => (i === idx ? { ...x, ...updates } : x)),
    }));

  const updatePointTimes = (idx: number, nextStart: string, nextEnd: string) => {
    const mins = calcLeakDurationMinutesFromTimes(nextStart, nextEnd);
    patchBlowOff(idx, {
      startTime: nextStart,
      endTime: nextEnd,
      ...(mins !== null ? { durationMinutes: String(mins) } : {}),
    });
  };

  const status = fields.flushingMeterStatus;
  const isOrificeMode = status === 'unreadable' || status === 'no_meter';
  const summary = computeFlushingVolume({
    meterStatus: status,
    flushingInitialRead: fields.flushingInitialRead,
    flushingFinalRead: fields.flushingFinalRead,
    blowOffs: fields.blowOffs,
  });

  const motherInvalidOrder =
    !isOrificeMode &&
    summary.motherMeterInitial !== null &&
    summary.motherMeterFinal !== null &&
    summary.motherMeterFinal < summary.motherMeterInitial;

  const addBlowOffPoint = () =>
    setFields((prev) => {
      const last = prev.blowOffs[prev.blowOffs.length - 1];
      return {
        ...prev,
        blowOffs: [
          ...prev.blowOffs,
          {
            name: `Blow-off ${prev.blowOffs.length + 1}`,
            initialRead: '',
            finalRead: '',
            ...(isOrificeMode && last?.diameterMm ? { diameterMm: last.diameterMm } : {}),
            ...(isOrificeMode && last?.dischargeCoeff
              ? { dischargeCoeff: last.dischargeCoeff }
              : isOrificeMode
                ? { dischargeCoeff: String(DEFAULT_DISCHARGE_COEFF) }
                : {}),
          },
        ],
      };
    });

  return (
    <FieldSection
      title="Line Flushing & Blow-Off Readings"
      tone="info"
      badge={
        summary.totalVolumeM3 !== null ? (
          <Badge size="sm" tone={isOrificeMode ? 'warn' : 'ok'}>
            {isOrificeMode ? 'Est. Flushed' : 'Flushed'}: {summary.totalVolumeM3.toFixed(2)} m³
          </Badge>
        ) : undefined
      }
      action={
        <button type="button" className="btn btn-add btn-sm" onClick={addBlowOffPoint}>
          + Add Point
        </button>
      }
    >
      <div className="field-subpanel">
        <span className="section-eyebrow">Mother Meter Availability</span>
        <div className="row-wrap">
          {FLUSHING_METER_STATUS_OPTIONS.map((opt) => (
            <ChipButton
              key={opt.id}
              active={status === opt.id}
              tone={opt.id === 'metered' ? 'ok' : 'warn'}
              onClick={() => patch({ flushingMeterStatus: opt.id as FlushingMeterStatus })}
            >
              {opt.label}
            </ChipButton>
          ))}
        </div>
      </div>

      {!isOrificeMode ? (
        <div className="stack-xs">
          <div className="form-grid-sm">
            <FormField label="Main Meter Initial (m³)">
              <input
                className="input"
                type="number"
                step="0.01"
                value={fields.flushingInitialRead}
                onChange={(e) => patch({ flushingInitialRead: e.target.value })}
              />
            </FormField>
            <FormField label="Main Meter Final (m³)">
              <input
                className="input"
                type="number"
                step="0.01"
                value={fields.flushingFinalRead}
                onChange={(e) => patch({ flushingFinalRead: e.target.value })}
              />
            </FormField>
          </div>
          {motherInvalidOrder && (
            <div className="field-error">Final reading must be greater than or equal to Initial reading.</div>
          )}
        </div>
      ) : (
        <div className="alert alert-warn text-xs">
          {status === 'unreadable'
            ? 'Mother meter marked unreadable/defective — computing theoretical orifice volume per blow-off point (Q = μA√(2ΔP/ρ), V = Q·t).'
            : 'Area has no existing mother meter — computing theoretical orifice volume per blow-off point (Q = μA√(2ΔP/ρ), V = Q·t).'}
        </div>
      )}

      {fields.blowOffs.map((bo, idx) => {
        const pt = summary.blowOffPoints[idx];
        const muVal = bo.dischargeCoeff?.trim() || String(DEFAULT_DISCHARGE_COEFF);
        const showCustomMu = Boolean(customMuRows[idx] || !presetMus.has(muVal));

        if (!isOrificeMode) {
          return (
            <div key={idx} className="field-subpanel">
              {fields.blowOffs.length > 1 && (
                <div className="row-between">
                  <span className="section-eyebrow">Blow-Off #{idx + 1}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-soft"
                    aria-label={`Remove blow-off point ${idx + 1}`}
                    onClick={() =>
                      setFields((prev) => ({
                        ...prev,
                        blowOffs: prev.blowOffs.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    Remove
                  </button>
                </div>
              )}
              <div className="form-grid-xs">
                <input
                  className="input"
                  placeholder="Point name"
                  value={bo.name}
                  onChange={(e) => patchBlowOff(idx, { name: e.target.value })}
                />
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  placeholder="Initial"
                  value={bo.initialRead}
                  onChange={(e) => patchBlowOff(idx, { initialRead: e.target.value })}
                />
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  placeholder="Final"
                  value={bo.finalRead}
                  onChange={(e) => patchBlowOff(idx, { finalRead: e.target.value })}
                />
              </div>
            </div>
          );
        }

        return (
          <div key={idx} className="field-subpanel">
            <div className="row-sm">
              <input
                className="input flex-1"
                placeholder={`Blow-off ${idx + 1} location/name`}
                value={bo.name}
                onChange={(e) => patchBlowOff(idx, { name: e.target.value })}
              />
              {pt?.orifice && (
                <Badge size="sm" tone="info">
                  {pt.orifice.totalVolumeM3.toFixed(2)} m³
                </Badge>
              )}
              {fields.blowOffs.length > 1 && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-soft"
                  aria-label={`Remove blow-off point ${idx + 1}`}
                  onClick={() =>
                    setFields((prev) => ({
                      ...prev,
                      blowOffs: prev.blowOffs.filter((_, i) => i !== idx),
                    }))
                  }
                >
                  ✕
                </button>
              )}
            </div>

            <div className="form-grid-xs">
              <FormField label="Blow-Off Diameter d (mm)">
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="0.1"
                  placeholder="e.g. 50"
                  value={bo.diameterMm ?? ''}
                  onChange={(e) => patchBlowOff(idx, { diameterMm: e.target.value })}
                />
              </FormField>
              <FormField label="Residual Pressure (PSI)">
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="0.1"
                  placeholder="e.g. 30"
                  value={bo.pressurePsi ?? ''}
                  onChange={(e) => patchBlowOff(idx, { pressurePsi: e.target.value })}
                />
              </FormField>
              <FormField label="Discharge Coeff. (μ)">
                <select
                  className="input"
                  value={showCustomMu ? '__custom' : muVal}
                  onChange={(e) => {
                    if (e.target.value === '__custom') {
                      setCustomMuRows((prev) => ({ ...prev, [idx]: true }));
                      return;
                    }
                    setCustomMuRows((prev) => ({ ...prev, [idx]: false }));
                    patchBlowOff(idx, { dischargeCoeff: e.target.value });
                  }}
                >
                  {FLUSHING_DISCHARGE_COEFF_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                  <option value="__custom">Custom μ…</option>
                </select>
              </FormField>
            </div>

            <div className="row-wrap">
              <span className="text-secondary-xs">Quick bore:</span>
              {FLUSHING_BORE_PRESETS_MM.map((preset) => (
                <ChipButton
                  key={preset.mm}
                  size="xs"
                  active={bo.diameterMm === preset.mm}
                  tone="info"
                  onClick={() => patchBlowOff(idx, { diameterMm: preset.mm })}
                >
                  {preset.mm}mm ({preset.label})
                </ChipButton>
              ))}
            </div>

            {showCustomMu && (
              <FormField label="Custom μ (0.01 – 1.00)" className="w-full">
                <input
                  className="input"
                  style={{ maxWidth: 180 }}
                  type="number"
                  min="0.01"
                  max="1"
                  step="0.01"
                  value={bo.dischargeCoeff ?? ''}
                  onChange={(e) => patchBlowOff(idx, { dischargeCoeff: e.target.value })}
                />
              </FormField>
            )}

            <div className="form-grid-xs">
              <FormField label="Start Time">
                <input
                  className="input"
                  type="time"
                  value={bo.startTime ?? ''}
                  onChange={(e) => updatePointTimes(idx, e.target.value, bo.endTime ?? '')}
                />
              </FormField>
              <FormField label="End Time">
                <input
                  className="input"
                  type="time"
                  value={bo.endTime ?? ''}
                  onChange={(e) => updatePointTimes(idx, bo.startTime ?? '', e.target.value)}
                />
              </FormField>
              <FormField label="Duration (min)">
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="e.g. 44"
                  value={bo.durationMinutes ?? ''}
                  onChange={(e) => patchBlowOff(idx, { durationMinutes: e.target.value })}
                />
              </FormField>
            </div>

            {pt?.orifice && (
              <div className="text-xs font-bold" style={{ color: 'var(--info-fg)' }}>
                Q = {pt.orifice.flowM3PerSec.toFixed(4)} m³/s ({pt.orifice.flowLps.toFixed(2)} L/s) · A ={' '}
                {pt.orifice.areaM2.toFixed(4)} m² · ΔP = {pt.orifice.deltaPa.toFixed(2)} Pa · t ={' '}
                {pt.orifice.durationMinutes} min ({pt.orifice.durationHours.toFixed(2)} hrs)
              </div>
            )}
          </div>
        );
      })}

      {isOrificeMode && summary.totalVolumeM3 !== null && (
        <div className="alert alert-info stack-xs text-sm">
          <div className="row-between-wrap">
            <strong>Total Theoretical Flushing Volume: {summary.totalVolumeM3.toFixed(2)} m³</strong>
            <span>{summary.computedPointCount} of {summary.blowOffPoints.length} point(s) computed</span>
          </div>
          {summary.hasHighPressureDropWarning && (
            <div className="text-xs" style={{ color: 'var(--warn-fg)' }}>
              Note: Verify residual operating pressure right at the open blow-off — static system pressure on ≥40 mm outlets overestimates discharge when main pressure drops during flushing.
            </div>
          )}
        </div>
      )}
    </FieldSection>
  );
}
