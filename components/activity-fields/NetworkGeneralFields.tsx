'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';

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
    <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--info-border)' }}>
      <strong style={{ fontSize: 12.5, color: 'var(--accent)' }}>
        {activityType === 'low_pressure' ? 'Low Pressure Inspection Details' : 'No Water Supply Investigation Details'}
      </strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Account # (12-char auto-parse)
          <input className="input" value={fields.accountNumber} onChange={(e) => patch({ accountNumber: e.target.value })} placeholder="Optional 12-char account #" />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Account Name
          <input className="input" value={fields.accountName} onChange={(e) => patch({ accountName: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Observed Line Pressure (PSI)
          <input className="input" type="number" step="0.1" value={fields.pressurePsi} onChange={(e) => patch({ pressurePsi: e.target.value })} placeholder="e.g. 12.5" />
        </label>
      </div>
    </div>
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
    <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--violet-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 12.5, color: 'var(--violet-fg)' }}>Water Hauling / Tanker Log</strong>
        <button
          type="button"
          className="btn btn-add"
          style={{ minHeight: 30, padding: '3px 10px', fontSize: 12 }}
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
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
        <input className="input" placeholder="Vehicle Type" value={fields.vehicleType} onChange={(e) => patch({ vehicleType: e.target.value })} />
        <input className="input" placeholder="Plate #" value={fields.plateNumber} onChange={(e) => patch({ plateNumber: e.target.value })} />
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
        Driver: <strong>{leadOpName || 'Auto-filled from Lead Operator above'}</strong>
      </div>
      {fields.haulingCycles.map((c, idx) => (
        <div key={idx} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <input
            className="input"
            aria-label={`Trip ${idx + 1} source location`}
            style={{ flex: '1 1 140px', minWidth: 0 }}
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
            className="input"
            aria-label={`Trip ${idx + 1} delivery location`}
            style={{ flex: '1 1 140px', minWidth: 0 }}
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
    </div>
  );
}
