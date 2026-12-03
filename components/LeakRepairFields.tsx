'use client';

import { useState } from 'react';
import {
  DISCHARGE_COEFF_PRESETS,
  LEAK_MATERIAL_UNITS,
  LEAK_PIPE_BORE_PRESETS_MM,
  calcLeakDurationMinutesFromTimes,
  computeLeakVolumeLoss,
  type LeakFaultAttribution,
  type LeakOpeningShape,
  type LeakVolumeLossFormState,
} from '@/lib/leak-volume-loss';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { Badge, ChipButton, FieldSection, FormField } from '@/components/ui';

interface LeakRepairFieldsProps {
  activityType: string;
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

/**
 * Leak Repair, Leak Detection & Valve Replacement form section:
 * captures pipe/cause specs, Fault Attribution (NRW vs Customer/3rd-Party),
 * Torricelli orifice water-wastage volume inputs, and unit-aware Materials Used
 * (peso tariff & labor pricing are intentionally omitted and handled manually by Billing).
 */
export default function LeakRepairFields({
  activityType,
  fields,
  setFields,
}: LeakRepairFieldsProps) {
  const isRepair = activityType === 'leak_repair';
  const isValve = activityType === 'valve_replacement';
  const leak = fields.leakLoss;
  const presetValues = new Set(DISCHARGE_COEFF_PRESETS.map((p) => p.value));
  const [customMuMode, setCustomMuMode] = useState(
    () => Boolean(leak.dischargeCoeff) && !presetValues.has(leak.dischargeCoeff),
  );

  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  const patchLeak = (updates: Partial<LeakVolumeLossFormState>) =>
    setFields((prev) => ({
      ...prev,
      leakLoss: { ...prev.leakLoss, ...updates },
    }));

  const updateTimesAndDuration = (nextReported: string, nextIsolated: string) => {
    const mins = calcLeakDurationMinutesFromTimes(nextReported, nextIsolated);
    patchLeak({
      leakReportedAt: nextReported,
      valveIsolatedAt: nextIsolated,
      ...(mins !== null ? { durationMinutes: String(mins) } : {}),
    });
  };

  const computed = isRepair ? computeLeakVolumeLoss(leak) : null;

  return (
    <FieldSection
      title={isValve ? 'Valve Details & Materials' : 'Leak Details, Water Loss & Materials'}
      tone={isValve ? 'teal' : 'danger'}
      badge={
        computed ? (
          <Badge size="sm" tone="warn">
            Est. Water Loss: {computed.totalVolumeM3.toFixed(2)} m³
          </Badge>
        ) : undefined
      }
    >
      <div className="form-grid-md">
        <FormField label="Pipe / Valve Size &amp; Spec">
          <input
            className="input"
            value={fields.pipeSize}
            onChange={(e) => patch({ pipeSize: e.target.value })}
            placeholder={isValve ? 'e.g. 2" Gate Valve / Brass' : 'e.g. 2" Stand Pipe / uPVC'}
          />
        </FormField>
        <FormField label={isValve ? 'Replacement Cause / Action' : 'Leak Classification / Cause'}>
          <input
            className="input"
            value={fields.leakType}
            onChange={(e) => patch({ leakType: e.target.value })}
            placeholder={isValve ? 'e.g. Defective / seized gate valve' : 'e.g. Hit by Car / Saddle clamp / Joint'}
          />
        </FormField>
      </div>

      {isRepair && (
        <>
          <div className="field-subpanel">
            <div className="row-between-wrap">
              <span className="section-eyebrow">Fault Attribution</span>
              <div className="row-wrap">
                {(
                  [
                    { id: 'natural_nrw', label: 'Natural / Wear (Company NRW)' },
                    { id: 'third_party', label: 'Customer / 3rd-Party Fault' },
                  ] as ReadonlyArray<{ id: LeakFaultAttribution; label: string }>
                ).map((opt) => (
                  <ChipButton
                    key={opt.id}
                    active={leak.faultAttribution === opt.id}
                    tone={opt.id === 'third_party' ? 'danger' : 'info'}
                    onClick={() => patchLeak({ faultAttribution: opt.id })}
                  >
                    {opt.label}
                  </ChipButton>
                ))}
              </div>
            </div>

            {leak.faultAttribution === 'third_party' && (
              <div className="form-grid-md">
                <FormField label="Responsible Party / Customer Name">
                  <input
                    className="input"
                    value={leak.responsibleParty}
                    onChange={(e) => patchLeak({ responsibleParty: e.target.value })}
                    placeholder="e.g. Driver / Contractor / Homeowner"
                  />
                </FormField>
                <FormField label="Account # / Plate # / Reference">
                  <input
                    className="input"
                    value={leak.responsibleAccountNo}
                    onChange={(e) => patchLeak({ responsibleAccountNo: e.target.value })}
                    placeholder="Optional account, plate, or report #"
                  />
                </FormField>
              </div>
            )}
          </div>

          <div className="field-subpanel">
            <div className="row-between-wrap">
              <span className="section-eyebrow">Theoretical Water Loss (Torricelli Orifice)</span>
              <div className="row-xs">
                {(
                  [
                    { id: 'circular', label: 'Circular Hole (d)' },
                    { id: 'slit', label: 'Slit / Crack (L × W)' },
                  ] as ReadonlyArray<{ id: LeakOpeningShape; label: string }>
                ).map((shape) => (
                  <ChipButton
                    key={shape.id}
                    size="xs"
                    active={leak.openingShape === shape.id}
                    tone="accent"
                    onClick={() => patchLeak({ openingShape: shape.id })}
                  >
                    {shape.label}
                  </ChipButton>
                ))}
              </div>
            </div>

            {leak.openingShape === 'circular' ? (
              <div className="stack-xs">
                <div className="form-grid-sm">
                  <FormField label="Damage Diameter d (mm)">
                    <input
                      className="input"
                      type="number"
                      min="0"
                      step="0.1"
                      value={leak.diameterMm}
                      onChange={(e) => patchLeak({ diameterMm: e.target.value })}
                      placeholder="e.g. 50"
                    />
                  </FormField>
                  <FormField label="Operating / Residual Pressure (PSI)">
                    <input
                      className="input"
                      type="number"
                      min="0"
                      step="0.1"
                      value={leak.pressurePsi}
                      onChange={(e) => patchLeak({ pressurePsi: e.target.value })}
                      placeholder="e.g. 30"
                    />
                  </FormField>
                  <FormField label="Discharge Coeff. (μ)">
                    <select
                      className="input"
                      value={customMuMode ? '__custom' : leak.dischargeCoeff}
                      onChange={(e) => {
                        if (e.target.value === '__custom') {
                          setCustomMuMode(true);
                          return;
                        }
                        setCustomMuMode(false);
                        patchLeak({ dischargeCoeff: e.target.value });
                      }}
                    >
                      {DISCHARGE_COEFF_PRESETS.map((p) => (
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
                  {LEAK_PIPE_BORE_PRESETS_MM.map((preset) => (
                    <ChipButton
                      key={preset.mm}
                      size="xs"
                      active={leak.diameterMm === preset.mm}
                      tone="info"
                      onClick={() => patchLeak({ diameterMm: preset.mm })}
                    >
                      {preset.mm}mm ({preset.label})
                    </ChipButton>
                  ))}
                </div>
              </div>
            ) : (
              <div className="form-grid-xs">
                <FormField label="Crack Length L (mm)">
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.1"
                    value={leak.slitLengthMm}
                    onChange={(e) => patchLeak({ slitLengthMm: e.target.value })}
                    placeholder="e.g. 30"
                  />
                </FormField>
                <FormField label="Crack Width W (mm)">
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.1"
                    value={leak.slitWidthMm}
                    onChange={(e) => patchLeak({ slitWidthMm: e.target.value })}
                    placeholder="e.g. 2"
                  />
                </FormField>
                <FormField label="Residual Pressure (PSI)">
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.1"
                    value={leak.pressurePsi}
                    onChange={(e) => patchLeak({ pressurePsi: e.target.value })}
                    placeholder="e.g. 30"
                  />
                </FormField>
                <FormField label="Discharge Coeff. (μ)">
                  <select
                    className="input"
                    value={customMuMode ? '__custom' : leak.dischargeCoeff}
                    onChange={(e) => {
                      if (e.target.value === '__custom') {
                        setCustomMuMode(true);
                        return;
                      }
                      setCustomMuMode(false);
                      patchLeak({ dischargeCoeff: e.target.value });
                    }}
                  >
                    {DISCHARGE_COEFF_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                    <option value="__custom">Custom μ…</option>
                  </select>
                </FormField>
              </div>
            )}

            {customMuMode && (
              <FormField label="Custom μ (0.01 – 1.00)">
                <input
                  className="input"
                  style={{ maxWidth: 180 }}
                  type="number"
                  min="0.01"
                  max="1"
                  step="0.01"
                  value={leak.dischargeCoeff}
                  onChange={(e) => patchLeak({ dischargeCoeff: e.target.value })}
                />
              </FormField>
            )}

            <div className="form-grid-xs">
              <FormField label="Leak Reported Time">
                <input
                  className="input"
                  type="time"
                  value={leak.leakReportedAt}
                  onChange={(e) => updateTimesAndDuration(e.target.value, leak.valveIsolatedAt)}
                />
              </FormField>
              <FormField label="Valve Isolated Time">
                <input
                  className="input"
                  type="time"
                  value={leak.valveIsolatedAt}
                  onChange={(e) => updateTimesAndDuration(leak.leakReportedAt, e.target.value)}
                />
              </FormField>
              <FormField label="Water-Flow Duration (min)">
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="0.5"
                  value={leak.durationMinutes}
                  onChange={(e) => patchLeak({ durationMinutes: e.target.value })}
                  placeholder="e.g. 44"
                />
              </FormField>
            </div>

            {computed && (
              <div className="alert alert-info stack-xs text-sm">
                <div className="row-between-wrap">
                  <strong>Total Theoretical Volume Loss: {computed.totalVolumeM3.toFixed(2)} m³</strong>
                  <span>Duration: {computed.durationMinutes} min ({computed.durationHours.toFixed(2)} hrs)</span>
                </div>
                <div className="text-xs">
                  Q = {computed.flowM3PerSec.toFixed(4)} m³/s ({computed.flowLps.toFixed(2)} L/s) · A ={' '}
                  {computed.areaM2.toFixed(4)} m² ({computed.formulaAreaText}) · ΔP ={' '}
                  {computed.deltaPa.toFixed(2)} Pa
                </div>
                {computed.highPressureDropWarning && (
                  <div className="text-xs" style={{ color: 'var(--warn-fg)' }}>
                    Note: Verify residual operating pressure at the break — nominal static pressure on large ruptures (≥40 mm) overestimates flow if upstream pressure drops.
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      <div className="stack-xs">
        <div className="row-between">
          <span className="text-secondary-sm font-bold">
            Materials Used ({fields.usedMaterials.length})
          </span>
          <button
            type="button"
            className="btn btn-add btn-sm"
            onClick={() =>
              setFields((prev) => ({
                ...prev,
                usedMaterials: [...prev.usedMaterials, { item: '', qty: '1', unit: 'pcs' }],
              }))
            }
          >
            + Material
          </button>
        </div>

        {fields.usedMaterials.map((m, idx) => {
          const unitVal = m.unit ?? 'pcs';
          const hasCustomUnit = Boolean(
            unitVal && !LEAK_MATERIAL_UNITS.includes(unitVal as (typeof LEAK_MATERIAL_UNITS)[number]),
          );
          return (
            <div key={idx} className="field-subpanel row-wrap">
              <input
                className="input flex-1"
                style={{ flexBasis: 200 }}
                placeholder='Material description (e.g. 2" GI Coupling)'
                value={m.item}
                onChange={(e) =>
                  setFields((prev) => ({
                    ...prev,
                    usedMaterials: prev.usedMaterials.map((x, i) =>
                      i === idx ? { ...x, item: e.target.value } : x,
                    ),
                  }))
                }
              />
              <input
                className="input"
                style={{ flex: '0 1 88px', minWidth: 72 }}
                placeholder="Qty"
                value={m.qty}
                onChange={(e) =>
                  setFields((prev) => ({
                    ...prev,
                    usedMaterials: prev.usedMaterials.map((x, i) =>
                      i === idx ? { ...x, qty: e.target.value } : x,
                    ),
                  }))
                }
              />
              <select
                className="input"
                aria-label="Material unit"
                style={{ flex: '0 1 112px', minWidth: 96 }}
                value={unitVal}
                onChange={(e) =>
                  setFields((prev) => ({
                    ...prev,
                    usedMaterials: prev.usedMaterials.map((x, i) =>
                      i === idx ? { ...x, unit: e.target.value } : x,
                    ),
                  }))
                }
              >
                {hasCustomUnit && <option value={unitVal}>{unitVal}</option>}
                {LEAK_MATERIAL_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-danger-soft"
                aria-label={`Remove material ${idx + 1}`}
                onClick={() =>
                  setFields((prev) => ({
                    ...prev,
                    usedMaterials: prev.usedMaterials.filter((_, i) => i !== idx),
                  }))
                }
              >
                Remove
              </button>
            </div>
          );
        })}
      </div>
    </FieldSection>
  );
}
