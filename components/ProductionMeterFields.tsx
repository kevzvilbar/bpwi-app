'use client';

import type React from 'react';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import {
  INITIAL_PRODUCTION_METER_STATE,
  type ProductionMeterFormState,
} from '@/lib/production-meter-reading';
import { NWRB_MONTH_NAMES } from '@/lib/nwrb-extraction';
import { Badge, FieldSection, FormField } from '@/components/ui';

interface ProductionMeterFieldsProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  activityDate?: string;
}

function numOrNull(raw: string): number | null {
  const t = raw.trim();
  if (!t || !/^\d+(?:\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Form section for logging monthly/end-of-month Production / Flow Meter readings (NWRB). */
export default function ProductionMeterFields({
  fields,
  setFields,
  activityDate,
}: ProductionMeterFieldsProps) {
  const pm = { ...INITIAL_PRODUCTION_METER_STATE, ...(fields?.productionMeter ?? {}) };

  const patch = (updates: Partial<ProductionMeterFormState>) =>
    setFields((prev) => ({
      ...prev,
      productionMeter: { ...INITIAL_PRODUCTION_METER_STATE, ...(prev.productionMeter ?? {}), ...updates },
    }));

  const initNum = numOrNull(pm.initialReadingM3);
  const finNum = numOrNull(pm.finalReadingM3);
  const computedConsumption =
    initNum !== null && finNum !== null && finNum >= initNum
      ? Math.round((finNum - initNum) * 100) / 100
      : numOrNull(pm.directConsumptionM3);

  const defaultMonth =
    activityDate && /^\d{4}-\d{2}/.test(activityDate) ? Number(activityDate.slice(5, 7)) : null;
  const defaultYear = activityDate && /^\d{4}/.test(activityDate) ? activityDate.slice(0, 4) : '';
  const shownMonth = pm.readingMonth ? Number(pm.readingMonth) : defaultMonth;
  const shownYear = pm.readingYear || defaultYear;

  return (
    <FieldSection
      title="Production / Flow Meter Reading (NWRB)"
      tone="info"
      badge={
        computedConsumption !== null ? (
          <Badge tone="ok" size="sm">
            {computedConsumption.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m³
          </Badge>
        ) : (
          <Badge tone="info" size="sm">MED-21-Ro</Badge>
        )
      }
    >
      <div className="text-secondary-xs">
        Syncs directly into the source&apos;s monthly NWRB Water Extraction record
        {shownMonth && shownYear ? ` (${NWRB_MONTH_NAMES[shownMonth - 1]} ${shownYear})` : ''}. Attach a clear
        meter dial photo below for audit verification.
      </div>

      <div className="form-grid-sm">
        <FormField label="Final Meter Reading (m³) *">
          <input
            className="input"
            aria-label="Production meter final reading"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            placeholder="e.g. 142580.50"
            value={pm.finalReadingM3}
            onChange={(e) => patch({ finalReadingM3: e.target.value })}
          />
        </FormField>

        <FormField label="Initial Reading (m³, optional — auto-carries prior month)">
          <input
            className="input"
            aria-label="Production meter initial reading"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            placeholder="Leave blank to use prior Final"
            value={pm.initialReadingM3}
            onChange={(e) => patch({ initialReadingM3: e.target.value })}
          />
        </FormField>
      </div>

      <div className="form-grid-sm">
        <FormField label="Direct Consumption (m³, optional)">
          <input
            className="input"
            aria-label="Production direct consumption"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            placeholder={computedConsumption !== null ? String(computedConsumption) : 'e.g. 2995.00'}
            value={pm.directConsumptionM3}
            onChange={(e) => patch({ directConsumptionM3: e.target.value })}
          />
        </FormField>

        <FormField label="Meter Serial No. (optional)">
          <input
            className="input"
            aria-label="Production meter serial no"
            type="text"
            placeholder="Optional dial verification serial"
            value={pm.meterSerialNo}
            onChange={(e) => patch({ meterSerialNo: e.target.value })}
          />
        </FormField>
      </div>

      <div className="form-grid-sm">
        <FormField label="NWRB Reporting Month (optional)">
          <select
            className="input"
            aria-label="NWRB reporting month"
            value={pm.readingMonth}
            onChange={(e) => patch({ readingMonth: e.target.value })}
          >
            <option value="">
              Auto from log date{defaultMonth ? ` (${NWRB_MONTH_NAMES[defaultMonth - 1]})` : ''}
            </option>
            {NWRB_MONTH_NAMES.map((name, idx) => (
              <option key={name} value={String(idx + 1)}>
                {name}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="NWRB Year (optional)">
          <input
            className="input"
            aria-label="NWRB reporting year"
            type="number"
            inputMode="numeric"
            min="2000"
            max="2100"
            step="1"
            placeholder={defaultYear ? `Auto (${defaultYear})` : '2026'}
            value={pm.readingYear}
            onChange={(e) => patch({ readingYear: e.target.value })}
          />
        </FormField>
      </div>

      <FormField label="Reading / Remarks (optional)">
        <input
          className="input"
          aria-label="Production meter note"
          type="text"
          placeholder="e.g. End-of-month extraction meter cutoff"
          value={pm.note}
          onChange={(e) => patch({ note: e.target.value })}
        />
      </FormField>
    </FieldSection>
  );
}
