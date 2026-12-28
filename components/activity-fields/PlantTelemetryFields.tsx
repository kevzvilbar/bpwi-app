'use client';

import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { manilaToday } from '@/lib/date';
import {
  PUMP_VFD_FIELD_KEYS,
  PUMP_VFD_FIELD_SPECS,
  resolvePumpVfdConfig,
  type PumpVfdFieldSpec,
} from '@/lib/pump-vfd';
import { ChipButton, FieldSection, FormField } from '@/components/ui';
import { PumpHouseReadings } from './PumpHouseReadings';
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
import { isPaviaPlantSite } from '@/lib/chemical-dosing';
import {
  DEFAULT_PAVIA_TARGET_TURBIDITY_NTU,
  evaluateInlineWaterQualityWarnings,
  PNSDW_MAX_TDS_PPM,
  PNSDW_MAX_TURBIDITY_NTU,
} from '@/lib/water-quality';

interface PlantFieldSetProps {
  activityDate?: string;
  editingId?: string;
  meterLocation?: string;
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  siteOrWell?: string;
}

function WaterQualityInputsBlock({
  fields,
  patch,
  siteOrWell,
}: {
  fields: ActivityDetailFieldsState;
  patch: (updates: Partial<ActivityDetailFieldsState>) => void;
  siteOrWell?: string;
}) {
  const isPavia = isPaviaPlantSite(siteOrWell);
  const warnings = evaluateInlineWaterQualityWarnings({
    isPavia,
    turbidityNtu: fields.turbidityNtu,
    tdsPpm: fields.tdsPpm,
    productTurbidityNtu: fields.productTurbidityNtu,
    productTdsPpm: fields.productTdsPpm,
  });

  return (
    <div
      className="stack-xs reading-section"
    >
      <div className="row-between-wrap u-gap-6px">
        <div className="text-secondary-xs u-font-weight-600">
          {isPavia ? 'Water Quality — Turbidity & TDS (Pavia Raw vs. Product)' : 'Water Quality — Turbidity & TDS'}
        </div>
        <div className="text-secondary-xs tabular-nums">
          {isPavia
            ? `PNSDW ≤ ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU (Target ≤ ${DEFAULT_PAVIA_TARGET_TURBIDITY_NTU.toFixed(1)}) · TDS ≤ ${PNSDW_MAX_TDS_PPM} ppm`
            : `PNSDW limits: ≤ ${PNSDW_MAX_TURBIDITY_NTU.toFixed(1)} NTU · ≤ ${PNSDW_MAX_TDS_PPM} ppm`}
        </div>
      </div>

      {isPavia ? (
        <div className="field-row field-row-pair">
          <FormField label="Raw Turbidity (NTU)">
            <input
              className="input tabular-nums"
              type="number"
              min="0"
              step="0.01"
              placeholder="e.g. 18.50"
              aria-label="Raw Turbidity (NTU)"
              value={fields.rawTurbidityNtu}
              onChange={(e) => patch({ rawTurbidityNtu: e.target.value })}
            />
          </FormField>
          <FormField label="Product Turbidity (NTU)">
            <input
              className="input tabular-nums"
              type="number"
              min="0"
              step="0.01"
              placeholder="e.g. 0.45"
              aria-label="Product Turbidity (NTU)"
              value={fields.productTurbidityNtu}
              onChange={(e) => patch({ productTurbidityNtu: e.target.value })}
            />
          </FormField>
          <FormField label="Raw TDS (ppm)">
            <input
              className="input tabular-nums"
              type="number"
              min="0"
              step="1"
              placeholder="e.g. 320"
              aria-label="Raw TDS (ppm)"
              value={fields.rawTdsPpm}
              onChange={(e) => patch({ rawTdsPpm: e.target.value })}
            />
          </FormField>
          <FormField label="Product TDS (ppm)">
            <input
              className="input tabular-nums"
              type="number"
              min="0"
              step="1"
              placeholder="e.g. 240"
              aria-label="Product TDS (ppm)"
              value={fields.productTdsPpm}
              onChange={(e) => patch({ productTdsPpm: e.target.value })}
            />
          </FormField>
          {fields.turbidityNtu.trim() !== '' && (
            <FormField label="Legacy Turbidity (NTU)">
              <input
                className="input tabular-nums"
                type="number"
                min="0"
                step="0.01"
                aria-label="Legacy Turbidity (NTU)"
                value={fields.turbidityNtu}
                onChange={(e) => patch({ turbidityNtu: e.target.value })}
              />
            </FormField>
          )}
        </div>
      ) : (
        <div className="field-row">
          <FormField label="Turbidity (NTU)">
            <input
              className="input tabular-nums"
              type="number"
              min="0"
              step="0.01"
              placeholder="e.g. 0.80"
              aria-label="Turbidity (NTU)"
              value={fields.turbidityNtu}
              onChange={(e) => patch({ turbidityNtu: e.target.value })}
            />
          </FormField>
          <FormField label="TDS (ppm)">
            <input
              className="input tabular-nums"
              type="number"
              min="0"
              step="1"
              placeholder="e.g. 260"
              aria-label="TDS (ppm)"
              value={fields.tdsPpm}
              onChange={(e) => patch({ tdsPpm: e.target.value })}
            />
          </FormField>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="stack-xs" role="status" aria-live="polite">
          {warnings.map((w) => (
            <div
              key={`${w.metric}-${w.tone}`}
              className={w.tone === 'danger' ? 'reading-warning is-danger' : 'reading-warning'}
            >
              {w.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PumpMonitoringFields({ fields, setFields, siteOrWell, activityDate, editingId, meterLocation }: PlantFieldSetProps) {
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
      <PumpHouseReadings activityDate={activityDate} editingId={editingId} meterLocation={meterLocation} fields={fields} patch={patch} siteOrWell={siteOrWell} />
      <div className="phr-group">
        <div className="phr-title">Chlorine</div>
        <div className="field-row">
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
            placeholder={chlorineUnlocked ? 'e.g. 0.50' : 'Locked'}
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
      </div>
      <WaterQualityInputsBlock fields={fields} patch={patch} siteOrWell={siteOrWell} />
      {vfdFields.length > 0 && (
        <div className="stack-xs reading-section">
          <div className="text-secondary-xs u-font-weight-600">
            VFD Controller Set Frequency (optional, 0–60 Hz)
          </div>
          <div className="field-row field-row-vfd">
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

export function WaterSamplingFields({ fields, setFields, siteOrWell }: PlantFieldSetProps) {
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
    <FieldSection title="Water Quality Sampling" tone="teal">
      <div className="field-row">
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
        <FormField label="pH Level">
          <input
            className="input tabular-nums"
            type="number"
            step="0.1"
            placeholder="e.g. 7.2"
            aria-label="pH Level"
            value={fields.phLevel}
            onChange={(e) => patch({ phLevel: e.target.value })}
          />
        </FormField>
      </div>
      <div className="text-secondary-xs">
        {chlorineUnlocked
          ? `Free Cl₂ unlocked — will deduct ${fields.chlorineReagentSachets.trim()} pc(s) from Chlorine DPD Reagent inventory.`
          : CHLORINE_REAGENT_LOCK_HINT}
      </div>
      <WaterQualityInputsBlock fields={fields} patch={patch} siteOrWell={siteOrWell} />
    </FieldSection>
  );
}

export function FacilityOutageFields({ fields, setFields, activityDate, editingId, dateCorrection }: PlantFieldSetProps & { dateCorrection?: React.ReactNode }) {
  const causes = FACILITY_OUTAGE_CAUSES[fields.outageEvent];
  const changeEvent = (event: FacilityOutageEvent) =>
    setFields((prev) => ({
      ...prev,
      outageEvent: event,
      outageCause: isValidCause(event, prev.outageCause) ? prev.outageCause : defaultCauseFor(event),
    }));

  return (
    <FieldSection title="Shutdown / Restoration" tone="warn">
      <div className="field-row">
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
      <div className="field-row">
        <FormField
          label="Date it happened *"
          hint={editingId && !dateCorrection ? 'Ask an admin to correct the date.' : !editingId && fields.outageDate && fields.outageDate !== activityDate
            ? 'Changing the date keeps the selected shift and area. Check both before saving.'
            : undefined}
        >
          {dateCorrection || <input
            className="input"
            type="date"
            required
            disabled={Boolean(editingId)}
            max={manilaToday()}
            value={fields.outageDate || activityDate || ''}
            onChange={(e) => setFields((prev) => ({ ...prev, outageDate: e.target.value }))}
          />}
        </FormField>
        <FormField label={fields.outageEvent === 'shutdown' ? 'Shutdown time *' : 'Restoration time *'}>
          <input
            className="input"
            type="time"
            required
            value={fields.outageTime}
            onChange={(e) => setFields((prev) => ({ ...prev, outageTime: e.target.value }))}
          />
        </FormField>
      </div>
      <p className="text-secondary-xs">
        Use the time the facility actually stopped or restarted, not the time you are logging it. Log a Restoration when it is back online.
      </p>
    </FieldSection>
  );
}

export function ThermalScanningFields({ fields, setFields }: PlantFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection title="Thermal Scanning Readings" tone="warn">
      <div className="field-row">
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
      <div className="field-row">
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
