'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { FieldSection, FormField } from '@/components/ui';

interface NetworkFieldSetProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

export function PressureComplaintFields({
  activityType,
  fields,
  setFields,
}: NetworkFieldSetProps & { activityType: string }) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection
      title={activityType === 'low_pressure' ? 'Low Pressure Inspection Details' : 'No Water Supply Investigation Details'}
      tone="info"
    >
      <div className="form-grid-sm">
        <FormField label="Account # (12-char auto-parse)">
          <input className="input" value={fields.accountNumber} onChange={(e) => patch({ accountNumber: e.target.value })} placeholder="Optional 12-char account #" />
        </FormField>
        <FormField label="Account Name">
          <input className="input" value={fields.accountName} onChange={(e) => patch({ accountName: e.target.value })} />
        </FormField>
        <FormField label="Observed Line Pressure (PSI)">
          <input className="input" type="number" step="0.1" value={fields.pressurePsi} onChange={(e) => patch({ pressurePsi: e.target.value })} placeholder="e.g. 12.5" />
        </FormField>
      </div>
    </FieldSection>
  );
}

export function TankeringFields({
  fields,
  setFields,
  leadOpName,
}: NetworkFieldSetProps & { leadOpName?: string }) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection
      title="Water Hauling / Tanker Log"
      tone="violet"
      action={
        <button
          type="button"
          className="btn btn-add btn-sm"
          onClick={() =>
            setFields((prev) => ({
              ...prev,
              haulingCycles: [
                ...prev.haulingCycles,
                { sourceLocation: '', deliveryLocation: '', volumeM3: '', loadingTime: '', injectionTime: '' },
              ],
            }))
          }
        >
          + Trip Cycle
        </button>
      }
    >
      <div className="form-grid-sm">
        <input className="input" placeholder="Vehicle Type" value={fields.vehicleType} onChange={(e) => patch({ vehicleType: e.target.value })} />
        <input className="input" placeholder="Plate #" value={fields.plateNumber} onChange={(e) => patch({ plateNumber: e.target.value })} />
      </div>
      <div className="text-secondary-xs">
        Driver: <strong>{leadOpName || 'Auto-filled from Lead Operator above'}</strong>
      </div>
      {fields.haulingCycles.map((c, idx) => (
        <div key={idx} className="row-wrap">
          <input
            className="input flex-1"
            aria-label={`Trip ${idx + 1} source location`}
            placeholder="Source"
            value={c.sourceLocation}
            onChange={(e) =>
              setFields((prev) => ({
                ...prev,
                haulingCycles: prev.haulingCycles.map((x, i) => (i === idx ? { ...x, sourceLocation: e.target.value } : x)),
              }))
            }
          />
          <input
            className="input flex-1"
            aria-label={`Trip ${idx + 1} delivery location`}
            placeholder="Delivery site"
            value={c.deliveryLocation}
            onChange={(e) =>
              setFields((prev) => ({
                ...prev,
                haulingCycles: prev.haulingCycles.map((x, i) => (i === idx ? { ...x, deliveryLocation: e.target.value } : x)),
              }))
            }
          />
          <input
            className="input"
            aria-label={`Trip ${idx + 1} volume in m³`}
            style={{ flex: '0 1 100px', minWidth: 80 }}
            type="number"
            step="0.1"
            placeholder="m³"
            value={c.volumeM3}
            onChange={(e) =>
              setFields((prev) => ({
                ...prev,
                haulingCycles: prev.haulingCycles.map((x, i) => (i === idx ? { ...x, volumeM3: e.target.value } : x)),
              }))
            }
          />
          {fields.haulingCycles.length > 1 && (
            <button
              type="button"
              className="btn btn-sm btn-danger-soft"
              aria-label={`Remove trip cycle ${idx + 1}`}
              onClick={() =>
                setFields((prev) => ({
                  ...prev,
                  haulingCycles: prev.haulingCycles.filter((_, i) => i !== idx),
                }))
              }
            >
              ✕
            </button>
          )}
        </div>
      ))}
    </FieldSection>
  );
}
