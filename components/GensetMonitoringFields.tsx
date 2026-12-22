'use client';

import { FormField } from './ui/FormField';
import TankLevels from './gensets/TankLevels';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import {
  GENSET_BATTERY_STATUS_OPTIONS,
  GENSET_COOLANT_LEVEL_OPTIONS,
  GENSET_DURATION_PRESETS_MIN,
  GENSET_EXHAUST_SMOKE_OPTIONS,
  GENSET_LEAK_STATUS_OPTIONS,
  GENSET_NOISE_STATUS_OPTIONS,
  GENSET_OIL_LEVEL_OPTIONS,
  GENSET_RUN_MODE_OPTIONS,
  evaluateGensetDurationGuidance,
  evaluateGensetHealth,
  type GensetBatteryStatus,
  type GensetCoolantLevel,
  type GensetExhaustSmoke,
  type GensetLeakStatus,
  type GensetMonitoringFormState,
  type GensetNoiseStatus,
  type GensetOilLevel,
  type GensetRunMode,
  type GensetUnitFuelType,
} from '@/lib/genset-monitoring';

interface GensetMonitoringFieldsProps {
  gensetId?: string | null;
  editing?: boolean;
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

export default function GensetMonitoringFields({ fields, setFields, gensetId, editing }: GensetMonitoringFieldsProps) {
  const g = fields.genset;
  const patchBase = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));
  const patchGenset = (updates: Partial<GensetMonitoringFormState>) =>
    setFields((prev) => ({ ...prev, genset: { ...prev.genset, ...updates } }));

  const durationGuidance = evaluateGensetDurationGuidance(g.runMode, g.runDurationMin, g.unitFuelType);
  const health = evaluateGensetHealth(g);
  const isSkippedRun = g.runMode === 'skipped_ran_outage';

  const verdictTone = health.verdict === 'READY' ? 'ok' : health.verdict === 'NEEDS_ATTENTION' ? 'warn' : 'danger';

  const handleFuelTypeChange = (nextFuel: GensetUnitFuelType) => {
    const nextCoolant: GensetCoolantLevel =
      nextFuel === 'Gasoline' && g.coolantLevel === 'Normal'
        ? 'N/A (Air-Cooled)'
        : nextFuel === 'Diesel' && g.coolantLevel === 'N/A (Air-Cooled)'
          ? 'Normal'
          : g.coolantLevel;
    patchGenset({ unitFuelType: nextFuel, coolantLevel: nextCoolant });
  };

  const handleRunModeChange = (nextMode: GensetRunMode) => {
    let nextCause = fields.gensetCause;
    if (nextMode === 'no_load_pms') nextCause = 'PMS';
    else if (nextMode === 'power_outage') nextCause = 'Power Outage';

    const nextSmoke: GensetExhaustSmoke =
      nextMode === 'skipped_ran_outage'
        ? 'N/A (Not Run)'
        : g.exhaustSmoke === 'N/A (Not Run)'
          ? 'Clear / Normal'
          : g.exhaustSmoke;

    setFields((prev) => ({
      ...prev,
      gensetCause: nextCause,
      ...(nextMode === 'skipped_ran_outage' ? {gensetInitialFuel:'',gensetFinalFuel:''} : {}),
      genset: {
        ...prev.genset,
        runMode: nextMode,
        runDurationMin: nextMode === 'skipped_ran_outage' ? '' : prev.genset.runDurationMin,
        exhaustSmoke: nextSmoke,
      },
    }));
  };

  return (
    <div className="card genset-inspection">
      {/* Header & Unit Fuel Toggle */}
      <div className="genset-heading">
        <strong className="genset-title">
          Genset Monitoring &amp; Weekly PMS Inspection
        </strong>
        <div className="genset-options">
          {(['Diesel', 'Gasoline'] as const).map((fuel) => {
            const active = g.unitFuelType === fuel;
            return (
              <button
                key={fuel}
                type="button"
                className="chip-btn"
                onClick={() => handleFuelTypeChange(fuel)}
                aria-pressed={active}
              >
                {fuel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 1: Exercise Run & Fuel Level */}
      <div className="field-row">
        <FormField label="Run Cause">
          <select
            className="input"
            value={fields.gensetCause}
            onChange={(e) => patchBase({ gensetCause: e.target.value as ActivityDetailFieldsState['gensetCause'] })}
          >
            <option value="PMS">Weekly PMS</option>
            <option value="Routine">Routine Test</option>
            <option value="Power Outage">Power Outage</option>
          </select>
        </FormField>
        <FormField label="Exercise / Run Mode">
          <select
            className="input"
            value={g.runMode}
            onChange={(e) => handleRunModeChange(e.target.value as GensetRunMode)}
          >
            {GENSET_RUN_MODE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </FormField>
      </div>

      <div className="field-row">
        <div className="field-group">
          <div className="field-label">
            <div className="genset-duration-label">
              <span>Run Duration (mins)</span>
              {!isSkippedRun && (
                <span className="genset-options">
                  {GENSET_DURATION_PRESETS_MIN.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => patchGenset({ runDurationMin: String(m) })}
                      aria-pressed={g.runDurationMin === String(m)}
                    >
                      {m}m
                    </button>
                  ))}
                </span>
              )}
            </div>
            <input
              className="input"
              type="number"
              aria-label="Run Duration (mins)"
              min="1"
              step="1"
              disabled={isSkippedRun}
              placeholder={isSkippedRun ? 'Skipped (ran on outage)' : '15–20 recommended'}
              value={g.runDurationMin}
              onChange={(e) => patchGenset({ runDurationMin: e.target.value })}
            />
          </div>
        </div>
        <FormField label="Hour Meter (hrs)">
          <input
            className="input"
            type="number"
            step="0.1"
            placeholder="e.g. 412.5"
            value={fields.runningHours}
            onChange={(e) => patchBase({ runningHours: e.target.value })}
          />
        </FormField>
      </div>
      {!isSkippedRun && <>
        {gensetId && !editing && <TankLevels units={[{id:gensetId,control_no:''}]}
          onUse={(value,fuelUnit) => setFields(prev => ({...prev, gensetInitialFuel:value, gensetFinalFuel:'', genset:{...prev.genset,fuelUnit}}))}/>}
        {!gensetId && <small>Select a registered genset to track its tank balance.</small>}
        <FormField label="Fuel gauge unit">
          <select className="input" value={g.fuelUnit ?? ''} onChange={e => {
            const fuelUnit = e.target.value === '%' ? '%' : e.target.value === 'L' ? 'L' : '';
            setFields(prev => ({...prev, gensetInitialFuel:prev.genset.fuelUnit ? '' : prev.gensetInitialFuel,
              gensetFinalFuel:prev.genset.fuelUnit ? '' : prev.gensetFinalFuel, genset:{...prev.genset,fuelUnit}}));
          }}>
            <option value="">Select unit</option><option value="L">Litres (L)</option><option value="%">Percentage (%)</option>
          </select>
        </FormField>
        <div className="field-row field-row-pair">
          <FormField label={<>Initial fuel {g.fuelUnit}</>}>
            <input
              className="input"
              type="number"
              min="0" max={g.fuelUnit === '%' ? 100 : undefined} step="0.001"
              value={fields.gensetInitialFuel}
              onChange={(e) => patchBase({ gensetInitialFuel: e.target.value })}
            />
          </FormField>
          <FormField label={<>Final fuel {g.fuelUnit}</>}>
            <input
              className="input"
              type="number"
              min="0" max={g.fuelUnit === '%' ? 100 : undefined} step="0.001"
              value={fields.gensetFinalFuel}
              onChange={(e) => patchBase({ gensetFinalFuel: e.target.value })}
            />
          </FormField>
        </div>
        {g.fuelUnit && fields.gensetInitialFuel && fields.gensetFinalFuel && <div role="status" className="phr-note">
          {Number(fields.gensetFinalFuel)>Number(fields.gensetInitialFuel) ? 'Record refills separately.' :
            'Gauge decrease: ' + Number((Number(fields.gensetInitialFuel)-Number(fields.gensetFinalFuel)).toFixed(3)) +
              (g.fuelUnit === 'L' ? ' L' : ' percentage points. No litre conversion.')}
        </div>}
      </>}

      {durationGuidance && (
        <div className="genset-feedback" data-tone={durationGuidance.tone}>
          {durationGuidance.message}
        </div>
      )}

      {/* Section 2: Fluid Levels & Battery */}
      <div className="field-row field-row-pair">
        <FormField label="Engine Oil Level">
          <select
            className="input"
            value={g.oilLevel}
            onChange={(e) => patchGenset({ oilLevel: e.target.value as GensetOilLevel })}
          >
            {GENSET_OIL_LEVEL_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Coolant / Radiator">
          <select
            className="input"
            value={g.coolantLevel}
            onChange={(e) => patchGenset({ coolantLevel: e.target.value as GensetCoolantLevel })}
          >
            {GENSET_COOLANT_LEVEL_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Battery &amp; Cranking">
          <select
            className="input"
            value={g.batteryStatus}
            onChange={(e) => patchGenset({ batteryStatus: e.target.value as GensetBatteryStatus })}
          >
            {GENSET_BATTERY_STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Battery Voltage (V, opt.)">
          <input
            className="input"
            type="number"
            step="0.1"
            placeholder="e.g. 12.6 / 25.4"
            value={g.batteryVoltageV}
            onChange={(e) => patchGenset({ batteryVoltageV: e.target.value })}
          />
        </FormField>
      </div>

      {/* Section 3: Mechanical / Exhaust Observations & Optional Output */}
      <div className="field-row">
        <FormField label="Leaks Observed">
          <select
            className="input"
            value={g.leaksObserved}
            onChange={(e) => patchGenset({ leaksObserved: e.target.value as GensetLeakStatus })}
          >
            {GENSET_LEAK_STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Noise / Vibration">
          <select
            className="input"
            value={g.noiseVibration}
            onChange={(e) => patchGenset({ noiseVibration: e.target.value as GensetNoiseStatus })}
          >
            {GENSET_NOISE_STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Exhaust Smoke">
          <select
            className="input"
            value={g.exhaustSmoke}
            onChange={(e) => patchGenset({ exhaustSmoke: e.target.value as GensetExhaustSmoke })}
          >
            {GENSET_EXHAUST_SMOKE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </FormField>
      </div>
      <div className="field-row field-row-pair">
        <FormField label="Output Voltage (V, opt.)">
          <input
            className="input"
            type="number"
            step="1"
            placeholder="e.g. 230 / 400"
            value={g.outputVoltageV}
            onChange={(e) => patchGenset({ outputVoltageV: e.target.value })}
          />
        </FormField>
        <FormField label="Frequency (Hz, opt.)">
          <input
            className="input"
            type="number"
            step="0.1"
            placeholder="e.g. 60.0"
            value={g.frequencyHz}
            onChange={(e) => patchGenset({ frequencyHz: e.target.value })}
          />
        </FormField>
      </div>

      <FormField label="Additional Observations / Maintenance Needed (optional)">
        <input
          className="input"
          placeholder="e.g. Topped up 1L SAE 15W-40, cleaned air filter, scheduled oil change next month"
          value={g.standbyNote}
          onChange={(e) => patchGenset({ standbyNote: e.target.value })}
        />
      </FormField>

      {/* Section 4: Live Standby Readiness Verdict */}
      <div className="genset-feedback" data-tone={verdictTone}>
        <div className="genset-heading">
          <span className="genset-verdict">
            Standby Status: {health.verdictLabel.toUpperCase()}
          </span>
          <span>
            {g.unitFuelType} · {g.oilLevel}
          </span>
        </div>
        {health.findings.length > 0 && (
          <div>
            <b>Flagged items:</b> {health.findings.join(' · ')}
          </div>
        )}
      </div>
    </div>
  );
}
