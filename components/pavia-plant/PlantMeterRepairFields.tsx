'use client';

import type { Dispatch, SetStateAction } from 'react';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import {
  BUILT_IN_PAVIA_REPAIR_METERS,
  INITIAL_PLANT_METER_REPAIR_STATE,
  PLANT_METER_REPAIR_ISSUE_OPTIONS,
  resolvePlantMeterDisplayName,
  resolvePlantMeterUnit,
  type PlantMeterRepairFormState,
} from '@/lib/activities/plant-meter-repair';
import { FormField } from '@/components/ui';

interface PlantMeterRepairFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: Dispatch<SetStateAction<ActivityDetailFieldsState>>;
}

/**
 * Dedicated form section for `plant_meter_repair` (Pavia Plant flow & power meters).
 * Kept completely separate from customer-account `meter_replacement`.
 */
export default function PlantMeterRepairFields({ fields, setFields }: PlantMeterRepairFieldsProps) {
  const pmr: PlantMeterRepairFormState = {
    ...INITIAL_PLANT_METER_REPAIR_STATE,
    ...(fields.plantMeterRepair ?? {}),
  };

  const update = (patch: Partial<PlantMeterRepairFormState>) => {
    setFields((prev) => ({
      ...prev,
      plantMeterRepair: {
        ...INITIAL_PLANT_METER_REPAIR_STATE,
        ...(prev.plantMeterRepair ?? {}),
        ...patch,
      },
    }));
  };

  const hasBuiltInMatch = BUILT_IN_PAVIA_REPAIR_METERS.some((m) => m.key === pmr.meterKey);
  const unit = resolvePlantMeterUnit(pmr.meterKey);

  return (
    <div className="field-subpanel stack-sm">
      <div className="row-between-wrap">
        <strong className="text-xs">Pavia Plant Meter Repair Details</strong>
        <span className="text-secondary-xs">
          Logging this repair automatically resolves any open remark on the selected meter.
        </span>
      </div>

      <div className="form-grid-sm">
        <FormField label="Pavia Plant Meter *">
          <select
            className="input"
            aria-label="Pavia Plant Meter"
            value={pmr.meterKey}
            onChange={(e) => {
              const nextKey = e.target.value;
              update({
                meterKey: nextKey,
                meterLabel: resolvePlantMeterDisplayName(nextKey),
              });
            }}
            required
          >
            {BUILT_IN_PAVIA_REPAIR_METERS.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label} ({m.unit})
              </option>
            ))}
            {!hasBuiltInMatch && pmr.meterKey && (
              <option value={pmr.meterKey}>
                {resolvePlantMeterDisplayName(pmr.meterKey, pmr.meterLabel)} ({unit})
              </option>
            )}
          </select>
        </FormField>

        <FormField label="Issue Found *">
          <select
            className="input"
            aria-label="Issue Found"
            value={PLANT_METER_REPAIR_ISSUE_OPTIONS.includes(pmr.issueFound) ? pmr.issueFound : 'Other'}
            onChange={(e) => update({ issueFound: e.target.value })}
          >
            {PLANT_METER_REPAIR_ISSUE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <FormField label="Repair / Servicing Action Taken *">
        <textarea
          className="input ho-textarea"
          rows={2}
          required
          aria-label="Repair / Servicing Action Taken"
          placeholder="e.g. Cleared debris from impeller, reseated ultrasonic transducer, verified flow registration…"
          value={pmr.repairAction}
          onChange={(e) => update({ repairAction: e.target.value })}
        />
      </FormField>

      <div className="form-grid-sm">
        <FormField label={`Reading Before Repair (${unit})`}>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            className="input"
            placeholder="Optional"
            value={pmr.meterReadingBefore}
            onChange={(e) => update({ meterReadingBefore: e.target.value })}
          />
        </FormField>

        <FormField label={`Reading After Repair (${unit})`}>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            className="input"
            placeholder="Optional"
            value={pmr.meterReadingAfter}
            onChange={(e) => update({ meterReadingAfter: e.target.value })}
          />
        </FormField>
      </div>

      <div className="form-grid-sm">
        <FormField label="Parts / Materials Used (optional)">
          <input
            type="text"
            className="input"
            placeholder="e.g. Gasket, grease, signal cable, O-ring…"
            value={pmr.partsUsed}
            onChange={(e) => update({ partsUsed: e.target.value })}
          />
        </FormField>

        <FormField label="Returned to Service?">
          <select
            className="input"
            aria-label="Returned to Service"
            value={pmr.returnedToService}
            onChange={(e) => update({ returnedToService: e.target.value === 'No' ? 'No' : 'Yes' })}
          >
            <option value="Yes">Yes — Meter back in service</option>
            <option value="No">No — Needs replacement / follow-up</option>
          </select>
        </FormField>
      </div>
    </div>
  );
}
