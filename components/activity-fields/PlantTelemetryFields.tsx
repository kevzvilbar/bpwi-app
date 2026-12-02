'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';

interface PlantFieldSetProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

export function PumpMonitoringFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--info-border)' }}>
      <strong style={{ fontSize: 12.5, color: 'var(--accent)' }}>Pump House Readings</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Pressure (PSI)
          <input className="input" type="number" step="0.1" value={fields.pressurePsi} onChange={(e) => patch({ pressurePsi: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Flow (LPS)
          <input className="input" type="number" step="0.1" value={fields.flowLps} onChange={(e) => patch({ flowLps: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Totalizer (m³)
          <input className="input" type="number" step="0.01" value={fields.totalizerReading} onChange={(e) => patch({ totalizerReading: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Chlorine Res. (mg/L)
          <input className="input" type="number" step="0.01" value={fields.chlorineResidual} onChange={(e) => patch({ chlorineResidual: e.target.value })} />
        </label>
      </div>
    </div>
  );
}

export function WaterSamplingFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--teal)' }}>
      <strong style={{ fontSize: 12.5, color: 'var(--teal)' }}>Water Quality / Chlorination Readings</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Free Cl₂ (mg/L)
          <input className="input" type="number" step="0.01" value={fields.chlorineResidual} onChange={(e) => patch({ chlorineResidual: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Turbidity (NTU)
          <input className="input" type="number" step="0.01" value={fields.turbidityNtu} onChange={(e) => patch({ turbidityNtu: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          pH Level
          <input className="input" type="number" step="0.1" value={fields.phLevel} onChange={(e) => patch({ phLevel: e.target.value })} />
        </label>
      </div>
    </div>
  );
}

export function ThermalScanningFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--warn-border)' }}>
      <strong style={{ fontSize: 12.5, color: 'var(--warn-fg)' }}>Thermal Scanning Readings</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Max Temp (°C)
          <input className="input" type="number" step="0.1" value={fields.maxTempC} onChange={(e) => patch({ maxTempC: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Hotspot Detected?
          <select className="input" value={fields.hotspotFound} onChange={(e) => patch({ hotspotFound: e.target.value as 'No' | 'Yes' })}>
            <option value="No">No (Normal)</option>
            <option value="Yes">Yes (Needs Attention)</option>
          </select>
        </label>
      </div>
    </div>
  );
}

export function WaterLevelFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--warn-border)' }}>
      <strong style={{ fontSize: 12.5, color: 'var(--warn-fg)' }}>Well Water Level (SWL &amp; PWL)</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Static Water Level — SWL (m)
          <input className="input" type="number" step="0.01" value={fields.swlMeters} onChange={(e) => patch({ swlMeters: e.target.value })} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Pumping Water Level — PWL (m)
          <input className="input" type="number" step="0.01" value={fields.pwlMeters} onChange={(e) => patch({ pwlMeters: e.target.value })} />
        </label>
      </div>
    </div>
  );
}
