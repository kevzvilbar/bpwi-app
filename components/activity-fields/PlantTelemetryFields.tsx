'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { FieldSection, FormField } from '@/components/ui';

interface PlantFieldSetProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

export function PumpMonitoringFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection title="Pump House Readings" tone="info">
      <div className="form-grid-xs">
        <FormField label="Pressure (PSI)">
          <input className="input" type="number" step="0.1" value={fields.pressurePsi} onChange={(e) => patch({ pressurePsi: e.target.value })} />
        </FormField>
        <FormField label="Flow (LPS)">
          <input className="input" type="number" step="0.1" value={fields.flowLps} onChange={(e) => patch({ flowLps: e.target.value })} />
        </FormField>
        <FormField label="Totalizer (m³)">
          <input className="input" type="number" step="0.01" value={fields.totalizerReading} onChange={(e) => patch({ totalizerReading: e.target.value })} />
        </FormField>
        <FormField label="Chlorine Res. (mg/L)">
          <input className="input" type="number" step="0.01" value={fields.chlorineResidual} onChange={(e) => patch({ chlorineResidual: e.target.value })} />
        </FormField>
      </div>
    </FieldSection>
  );
}

export function WaterSamplingFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection title="Water Quality / Chlorination Readings" tone="teal">
      <div className="form-grid-xs">
        <FormField label="Free Cl₂ (mg/L)">
          <input className="input" type="number" step="0.01" value={fields.chlorineResidual} onChange={(e) => patch({ chlorineResidual: e.target.value })} />
        </FormField>
        <FormField label="Turbidity (NTU)">
          <input className="input" type="number" step="0.01" value={fields.turbidityNtu} onChange={(e) => patch({ turbidityNtu: e.target.value })} />
        </FormField>
        <FormField label="pH Level">
          <input className="input" type="number" step="0.1" value={fields.phLevel} onChange={(e) => patch({ phLevel: e.target.value })} />
        </FormField>
      </div>
    </FieldSection>
  );
}

export function ThermalScanningFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection title="Thermal Scanning Readings" tone="warn">
      <div className="form-grid-sm">
        <FormField label="Max Temp (°C)">
          <input className="input" type="number" step="0.1" value={fields.maxTempC} onChange={(e) => patch({ maxTempC: e.target.value })} />
        </FormField>
        <FormField label="Hotspot Detected?">
          <select className="input" value={fields.hotspotFound} onChange={(e) => patch({ hotspotFound: e.target.value as 'No' | 'Yes' })}>
            <option value="No">No (Normal)</option>
            <option value="Yes">Yes (Needs Attention)</option>
          </select>
        </FormField>
      </div>
    </FieldSection>
  );
}

export function WaterLevelFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection title="Well Water Level (SWL & PWL)" tone="warn">
      <div className="form-grid-sm">
        <FormField label="Static Water Level — SWL (m)">
          <input className="input" type="number" step="0.01" value={fields.swlMeters} onChange={(e) => patch({ swlMeters: e.target.value })} />
        </FormField>
        <FormField label="Pumping Water Level — PWL (m)">
          <input className="input" type="number" step="0.01" value={fields.pwlMeters} onChange={(e) => patch({ pwlMeters: e.target.value })} />
        </FormField>
      </div>
    </FieldSection>
  );
}
