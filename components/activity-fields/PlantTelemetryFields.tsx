'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import {
  PUMP_VFD_FIELD_KEYS,
  PUMP_VFD_FIELD_SPECS,
  resolvePumpVfdConfig,
  type PumpVfdFieldSpec,
} from '@/lib/pump-vfd';
import { ChipButton, FieldSection, FormField } from '@/components/ui';
import {
  defaultCauseFor,
  FACILITY_OUTAGE_CAUSES,
  FACILITY_OUTAGE_EVENTS,
  isValidCause,
  type FacilityOutageEvent,
} from '@/lib/facility-outage';
import {
  CHLORINE_REAGENT_LOCK_HINT,
  hasReagentUsed,
  MAX_REAGENT_SACHETS_PER_LOG,
} from '@/lib/chlorine-reagent';

interface PlantFieldSetProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  siteOrWell?: string;
}

export function PumpMonitoringFields({ fields, setFields, siteOrWell }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  const vfdConfig = resolvePumpVfdConfig(siteOrWell);
  const vfdFields: PumpVfdFieldSpec[] = [...vfdConfig.fields];
  for (const key of PUMP_VFD_FIELD_KEYS) {
    if (fields[key]?.trim() && !vfdFields.some((f) => f.key === key)) {
      vfdFields.push(PUMP_VFD_FIELD_SPECS[key]);
    }
  }

  const chlorineUnlocked = hasReagentUsed(fields.chlorineReagentSachets);
  const handleReagentChange = (nextVal: string) => {
    const unlocked = hasReagentUsed(nextVal);
    patch({
      chlorineReagentSachets: nextVal,
      ...(unlocked ? {} : { chlorineResidual: '' }),
    });
  };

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
        <FormField label="Cl₂ DPD Reagents Used (pcs)">
          <input
            className="input"
            type="number"
            inputMode="numeric"
            min="0"
            max={MAX_REAGENT_SACHETS_PER_LOG}
            step="1"
            placeholder="0"
            aria-label="Cl₂ DPD Reagents Used (pcs)"
            value={fields.chlorineReagentSachets}
            onChange={(e) => handleReagentChange(e.target.value)}
          />
        </FormField>
        <FormField label="Chlorine Res. (mg/L / ppm)">
          <input
            className="input"
            type="number"
            min="0"
            step="0.01"
            disabled={!chlorineUnlocked}
            placeholder={chlorineUnlocked ? 'e.g. 0.50' : 'Use DPD reagent first'}
            aria-label="Chlorine Res. (mg/L / ppm)"
            value={chlorineUnlocked ? fields.chlorineResidual : ''}
            onChange={(e) => patch({ chlorineResidual: e.target.value })}
          />
        </FormField>
      </div>
      <div className="text-secondary-xs">
        {chlorineUnlocked
          ? `Free Cl₂ unlocked — will deduct ${fields.chlorineReagentSachets.trim()} pc(s) from Chlorine DPD Reagent inventory.`
          : CHLORINE_REAGENT_LOCK_HINT}
      </div>
      {vfdFields.length > 0 && (
        <div className="stack-xs" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
          <div className="text-secondary-xs" style={{ fontWeight: 600 }}>
            VFD Controller Set Frequency (optional, 0–60 Hz)
          </div>
          <div className={vfdFields.length >= 3 ? 'grid-3' : vfdFields.length === 2 ? 'form-grid-sm' : 'form-grid-xs'} style={{ gap: 10 }}>
            {vfdFields.map((spec) => (
              <FormField key={spec.key} label={spec.label}>
                <input
                  className="input"
                  type="number"
                  min="0"
                  max="60"
                  step="0.1"
                  placeholder="0–60"
                  aria-label={spec.label}
                  value={fields[spec.key]}
                  onChange={(e) => patch({ [spec.key]: e.target.value })}
                />
              </FormField>
            ))}
          </div>
          {vfdConfig.helperNote && (
            <div className="text-secondary-xs">{vfdConfig.helperNote}</div>
          )}
        </div>
      )}
    </FieldSection>
  );
}

export function WaterSamplingFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  const chlorineUnlocked = hasReagentUsed(fields.chlorineReagentSachets);
  const handleReagentChange = (nextVal: string) => {
    const unlocked = hasReagentUsed(nextVal);
    patch({
      chlorineReagentSachets: nextVal,
      ...(unlocked ? {} : { chlorineResidual: '' }),
    });
  };

  return (
    <FieldSection title="Water Quality / Chlorination Readings" tone="teal">
      <div className="form-grid-xs">
        <FormField label="Cl₂ DPD Reagents Used (pcs)">
          <input
            className="input"
            type="number"
            inputMode="numeric"
            min="0"
            max={MAX_REAGENT_SACHETS_PER_LOG}
            step="1"
            placeholder="0"
            aria-label="Cl₂ DPD Reagents Used (pcs)"
            value={fields.chlorineReagentSachets}
            onChange={(e) => handleReagentChange(e.target.value)}
          />
        </FormField>
        <FormField label="Free Cl₂ (mg/L / ppm)">
          <input
            className="input"
            type="number"
            min="0"
            step="0.01"
            disabled={!chlorineUnlocked}
            placeholder={chlorineUnlocked ? 'e.g. 0.60' : 'Use DPD reagent first'}
            aria-label="Free Cl₂ (mg/L / ppm)"
            value={chlorineUnlocked ? fields.chlorineResidual : ''}
            onChange={(e) => patch({ chlorineResidual: e.target.value })}
          />
        </FormField>
        <FormField label="Turbidity (NTU)">
          <input className="input" type="number" min="0" step="0.01" value={fields.turbidityNtu} onChange={(e) => patch({ turbidityNtu: e.target.value })} />
        </FormField>
        <FormField label="pH Level">
          <input className="input" type="number" step="0.1" value={fields.phLevel} onChange={(e) => patch({ phLevel: e.target.value })} />
        </FormField>
      </div>
      <div className="text-secondary-xs">
        {chlorineUnlocked
          ? `Free Cl₂ unlocked — will deduct ${fields.chlorineReagentSachets.trim()} pc(s) from Chlorine DPD Reagent inventory.`
          : CHLORINE_REAGENT_LOCK_HINT}
      </div>
    </FieldSection>
  );
}

export function FacilityOutageFields({ fields, setFields }: PlantFieldSetProps) {
  const causes = FACILITY_OUTAGE_CAUSES[fields.outageEvent];
  const changeEvent = (event: FacilityOutageEvent) =>
    setFields((prev) => ({
      ...prev,
      outageEvent: event,
      outageCause: isValidCause(event, prev.outageCause) ? prev.outageCause : defaultCauseFor(event),
    }));

  return (
    <FieldSection title="Shutdown / Restoration" tone="warn">
      <div className="form-grid-sm">
        <FormField label="Event *">
          <div className="row-wrap" role="group" aria-label="Event">
            {FACILITY_OUTAGE_EVENTS.map((ev) => (
              <ChipButton
                key={ev.id}
                active={fields.outageEvent === ev.id}
                tone={ev.id === 'shutdown' ? 'danger' : 'ok'}
                onClick={() => changeEvent(ev.id)}
              >
                {ev.label}
              </ChipButton>
            ))}
          </div>
        </FormField>
        <FormField label="Cause *">
          <select
            className="input"
            value={fields.outageCause}
            onChange={(e) => setFields((prev) => ({ ...prev, outageCause: e.target.value }))}
          >
            {causes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </FormField>
      </div>
      {fields.outageCause === 'other' && (
        <FormField label="Specify cause / action needed *">
          <input
            className="input"
            value={fields.outageCauseOther}
            maxLength={200}
            placeholder="e.g. Sump pump clogged"
            onChange={(e) => setFields((prev) => ({ ...prev, outageCauseOther: e.target.value }))}
          />
        </FormField>
      )}
      <p className="text-secondary-xs">
        The time of this event is the Completion Time below. Log a Restoration when the facility is back online.
      </p>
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
