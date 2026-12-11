'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import {
  PAVIA_PLANT_CONFIG_COLUMNS,
  PAVIA_PLANT_CONFIG_COLUMNS_LEGACY,
} from '@/lib/query-columns';
import {
  buildCustomMeterKey,
  DEFAULT_PAVIA_METER_LABELS,
  DEFAULT_PAVIA_PLANT_CONFIG,
  normalizeCustomMeters,
  type PaviaCustomMeterDef,
  type PaviaCustomMeterPfdStage,
  type PaviaCustomMeterUnit,
  type PaviaMeterKey,
  type PaviaMeterLabels,
  type PaviaPlantConfigRow,
} from '@/lib/pavia-plant-ops';
import { AlertBanner, Badge, FormField, Modal } from '@/components/ui';

interface PaviaPlantConfigModalProps {
  open: boolean;
  orgId: string;
  config: PaviaPlantConfigRow;
  onClose: () => void;
  onSaved: (nextConfig: PaviaPlantConfigRow) => void;
}

const BUILTIN_METER_META: ReadonlyArray<{
  key: PaviaMeterKey;
  serialStateKey: 'power' | 'intake' | 'preMmf' | 'postBf' | 'belcy' | 'dist' | 'free';
  defaultHint: string;
}> = [
  { key: 'power_meter_kwh', serialStateKey: 'power', defaultHint: 'Electric meter (kWh)' },
  { key: 'intake_raw_m3', serialStateKey: 'intake', defaultHint: 'Ultrasonic #1 raw intake' },
  { key: 'pre_mmf_m3', serialStateKey: 'preMmf', defaultHint: 'Ultrasonic #2 after settling' },
  { key: 'post_bf_product_m3', serialStateKey: 'postBf', defaultHint: 'FE after BF1-12 (optional)' },
  { key: 'belcy_commercial_m3', serialStateKey: 'belcy', defaultHint: '1" commercial tap before mother meter' },
  { key: 'distribution_m3', serialStateKey: 'dist', defaultHint: 'Mother / Network A distribution FE' },
  { key: 'free_water_m3', serialStateKey: 'free', defaultHint: 'Outside community water tap' },
];

const PFD_STAGE_OPTIONS: ReadonlyArray<{ value: PaviaCustomMeterPfdStage; label: string }> = [
  { value: 'none', label: 'No PFD stage (Daily Log & CSV only)' },
  { value: 'intake_dosing', label: 'Stage 1 — Raw Intake & Dosing' },
  { value: 'flocculation', label: 'Stage 2 — Flocculation' },
  { value: 'clarification', label: 'Stage 3 — Clarification' },
  { value: 'settling', label: 'Stage 4 — Settling' },
  { value: 'pre_mmf_feed', label: 'Stage 5 — Pre-MMF Feed' },
  { value: 'filtration', label: 'Stage 6 — MMF & 5 µm Bag Filters' },
  { value: 'product_storage', label: 'Stage 7 — Product Water Tanks' },
  { value: 'distribution', label: 'Stage 8 — Distribution & Cl2' },
];

export default function PaviaPlantConfigModal({
  open,
  orgId,
  config,
  onClose,
  onSaved,
}: PaviaPlantConfigModalProps) {
  const [multiplier, setMultiplier] = useState('1');
  const [targetTime, setTargetTime] = useState('08:00');
  const [minRecovery, setMinRecovery] = useState('75');
  const [maxSpecificEnergy, setMaxSpecificEnergy] = useState('1.0');
  const [maxTurbidity, setMaxTurbidity] = useState('1.0');
  const [maxClarifierLoss, setMaxClarifierLoss] = useState('15');
  const [maxPacDose, setMaxPacDose] = useState('60');
  const [powerSerial, setPowerSerial] = useState('');
  const [intakeSerial, setIntakeSerial] = useState('');
  const [preMmfSerial, setPreMmfSerial] = useState('');
  const [postBfSerial, setPostBfSerial] = useState('');
  const [belcySerial, setBelcySerial] = useState('');
  const [distSerial, setDistSerial] = useState('');
  const [freeSerial, setFreeSerial] = useState('');
  const [meterLabels, setMeterLabels] = useState<PaviaMeterLabels>({});
  const [customMeters, setCustomMeters] = useState<PaviaCustomMeterDef[]>([]);
  const [newMeterOpen, setNewMeterOpen] = useState(false);
  const [newMeterName, setNewMeterName] = useState('');
  const [newMeterUnit, setNewMeterUnit] = useState<PaviaCustomMeterUnit>('m³');
  const [newMeterPipe, setNewMeterPipe] = useState('');
  const [newMeterSerial, setNewMeterSerial] = useState('');
  const [newMeterStage, setNewMeterStage] = useState<PaviaCustomMeterPfdStage>('distribution');
  const [newMeterDelivered, setNewMeterDelivered] = useState(true);
  const [newMeterRequired, setNewMeterRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    const c = { ...DEFAULT_PAVIA_PLANT_CONFIG, ...config };
    setMultiplier(String(c.power_meter_multiplier));
    setTargetTime((c.target_reading_time || '08:00').slice(0, 5));
    setMinRecovery(String(c.min_recovery_pct));
    setMaxSpecificEnergy(String(c.max_specific_energy_kwh_m3));
    setMaxTurbidity(String(c.max_product_turbidity_ntu));
    setMaxClarifierLoss(String(c.max_clarifier_loss_pct));
    setMaxPacDose(String(c.max_pac_dose_mg_l));
    setPowerSerial(c.power_meter_serial ?? '');
    setIntakeSerial(c.intake_meter_serial ?? '');
    setPreMmfSerial(c.pre_mmf_meter_serial ?? '');
    setPostBfSerial(c.post_bf_meter_serial ?? '');
    setBelcySerial(c.belcy_meter_serial ?? '');
    setDistSerial(c.distribution_meter_serial ?? '');
    setFreeSerial(c.free_water_meter_serial ?? '');
    setMeterLabels(c.meter_labels ? { ...c.meter_labels } : {});
    setCustomMeters(normalizeCustomMeters(c.custom_meters));
    setNewMeterOpen(false);
    setNewMeterName('');
    setNewMeterUnit('m³');
    setNewMeterPipe('');
    setNewMeterSerial('');
    setNewMeterStage('distribution');
    setNewMeterDelivered(true);
    setNewMeterRequired(false);
    setErr('');
  }, [open, config]);

  if (!open) return null;

  const serialGetters: Record<'power' | 'intake' | 'preMmf' | 'postBf' | 'belcy' | 'dist' | 'free', [string, (v: string) => void]> = {
    power: [powerSerial, setPowerSerial],
    intake: [intakeSerial, setIntakeSerial],
    preMmf: [preMmfSerial, setPreMmfSerial],
    postBf: [postBfSerial, setPostBfSerial],
    belcy: [belcySerial, setBelcySerial],
    dist: [distSerial, setDistSerial],
    free: [freeSerial, setFreeSerial],
  };

  function handleAddCustomMeter() {
    const trimmed = newMeterName.trim();
    if (!trimmed) {
      setErr('Enter a display name for the new metering point.');
      return;
    }
    setErr('');
    const existingKeys = new Set(customMeters.map((m) => m.key));
    const nextSort = customMeters.reduce((mx, m) => Math.max(mx, m.sortOrder), 0) + 10;
    const item: PaviaCustomMeterDef = {
      key: buildCustomMeterKey(trimmed, existingKeys),
      name: trimmed,
      shortLabel: trimmed.length > 22 ? `${trimmed.slice(0, 20)}…` : trimmed,
      unit: newMeterUnit,
      pipeSize: newMeterPipe.trim() || null,
      serial: newMeterSerial.trim() || null,
      pfdStage: newMeterStage,
      countAsDelivered: newMeterUnit === 'm³' ? newMeterDelivered : false,
      isRequired: newMeterRequired,
      isActive: true,
      sortOrder: nextSort,
    };
    setCustomMeters((prev) => [...prev, item]);
    setNewMeterName('');
    setNewMeterPipe('');
    setNewMeterSerial('');
    setNewMeterOpen(false);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErr('');

    const mult = Number(multiplier || '1');
    const minRec = Number(minRecovery);
    const maxKwhM3 = Number(maxSpecificEnergy);
    const maxNtu = Number(maxTurbidity);
    const maxLoss = Number(maxClarifierLoss);
    const maxPac = Number(maxPacDose);

    if (!Number.isFinite(mult) || mult <= 0) {
      setErr('Power Meter Multiplier must be greater than 0.');
      return;
    }
    if (!Number.isFinite(minRec) || minRec < 0 || minRec > 100) {
      setErr('Minimum recovery (%) must be between 0 and 100.');
      return;
    }
    if (!Number.isFinite(maxKwhM3) || maxKwhM3 <= 0) {
      setErr('Max specific energy (kWh/m³) must be greater than 0.');
      return;
    }
    if (!Number.isFinite(maxNtu) || maxNtu <= 0) {
      setErr('Max product turbidity (NTU) must be greater than 0.');
      return;
    }
    if (!Number.isFinite(maxLoss) || maxLoss < 0 || maxLoss > 100) {
      setErr('Max clarifier loss (%) must be between 0 and 100.');
      return;
    }
    if (!Number.isFinite(maxPac) || maxPac <= 0) {
      setErr('Max PAC dose (mg/L) must be greater than 0.');
      return;
    }

    const cleanedLabels: PaviaMeterLabels = {};
    for (const meta of BUILTIN_METER_META) {
      const val = (meterLabels[meta.key] ?? '').trim();
      if (val && val !== DEFAULT_PAVIA_METER_LABELS[meta.key].label) {
        cleanedLabels[meta.key] = val;
      }
    }
    const cleanedCustom = customMeters.map((cm, idx) => ({
      ...cm,
      name: cm.name.trim() || cm.key,
      shortLabel: (cm.shortLabel ?? '').trim() || null,
      pipeSize: (cm.pipeSize ?? '').trim() || null,
      serial: (cm.serial ?? '').trim() || null,
      countAsDelivered: cm.unit === 'm³' ? Boolean(cm.countAsDelivered) : false,
      sortOrder: (idx + 1) * 10,
    }));
    if (cleanedCustom.some((cm) => !cm.name)) {
      setErr('All metering points must have a display name.');
      return;
    }

    setBusy(true);
    try {
      const basePayload = {
        organization_id: orgId,
        power_meter_multiplier: Math.round(mult * 10000) / 10000,
        target_reading_time: targetTime ? `${targetTime}:00` : '08:00:00',
        min_recovery_pct: Math.round(minRec * 100) / 100,
        max_specific_energy_kwh_m3: Math.round(maxKwhM3 * 1000) / 1000,
        max_product_turbidity_ntu: Math.round(maxNtu * 1000) / 1000,
        max_clarifier_loss_pct: Math.round(maxLoss * 100) / 100,
        max_pac_dose_mg_l: Math.round(maxPac * 100) / 100,
        power_meter_serial: powerSerial.trim() || null,
        intake_meter_serial: intakeSerial.trim() || null,
        pre_mmf_meter_serial: preMmfSerial.trim() || null,
        post_bf_meter_serial: postBfSerial.trim() || null,
        distribution_meter_serial: distSerial.trim() || null,
        free_water_meter_serial: freeSerial.trim() || null,
      };
      const fullPayload = {
        ...basePayload,
        belcy_meter_serial: belcySerial.trim() || null,
        meter_labels: cleanedLabels,
        custom_meters: cleanedCustom,
      };

      let { data, error } = await supabaseBrowser()
        .from('pavia_plant_config')
        .upsert(fullPayload as never, { onConflict: 'organization_id' })
        .select(PAVIA_PLANT_CONFIG_COLUMNS)
        .single();

      // Graceful fallback when migration 057 columns aren't applied yet
      if (error && /42703|PGRST204|belcy_meter_serial|meter_labels|custom_meters/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
        const retry = await supabaseBrowser()
          .from('pavia_plant_config')
          .upsert(basePayload, { onConflict: 'organization_id' })
          .select(PAVIA_PLANT_CONFIG_COLUMNS_LEGACY)
          .single();
        data = retry.data as typeof data;
        error = retry.error;
      }

      if (error) {
        setErr(error.message);
        return;
      }

      onSaved({
        ...DEFAULT_PAVIA_PLANT_CONFIG,
        ...(data as unknown as PaviaPlantConfigRow),
        belcy_meter_serial: (data as unknown as PaviaPlantConfigRow).belcy_meter_serial ?? (belcySerial.trim() || null),
        meter_labels: ((data as unknown as PaviaPlantConfigRow).meter_labels ?? cleanedLabels) as PaviaMeterLabels,
        custom_meters: normalizeCustomMeters((data as unknown as PaviaPlantConfigRow).custom_meters ?? cleanedCustom),
      });
      onClose();
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to save Pavia Plant technical settings.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pavia Plant Technical Settings"
      titleId="pavia-plant-config-title"
      subtitle="Shared across operators and heads (no ₱ prices): multiplier, alert thresholds, editable meter names, serials, and custom metering points."
      size="lg"
      busy={busy}
      asForm
      onSubmit={handleSave}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Plant Settings'}
          </button>
        </>
      }
    >
      <div className="stack-sm">
        {err && <AlertBanner tone="danger">{err}</AlertBanner>}

        <div className="form-grid-sm">
          <FormField label="Power Meter Multiplier (CT/PT) *">
            <input
              type="number"
              step="0.0001"
              min="0.0001"
              className="input"
              aria-label="Config Power Meter Multiplier"
              value={multiplier}
              onChange={(e) => setMultiplier(e.target.value)}
            />
          </FormField>
          <FormField label="Target Daily Reading Time *">
            <input
              type="time"
              className="input"
              aria-label="Target Daily Reading Time"
              value={targetTime}
              onChange={(e) => setTargetTime(e.target.value)}
            />
          </FormField>
        </div>

        <strong className="text-xs">Alert Thresholds</strong>
        <div className="form-grid-sm">
          <FormField label="Min Plant Recovery (%)">
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              className="input"
              aria-label="Min Recovery Pct"
              value={minRecovery}
              onChange={(e) => setMinRecovery(e.target.value)}
            />
          </FormField>
          <FormField label="Max Specific Energy (kWh/m³)">
            <input
              type="number"
              step="0.01"
              min="0.01"
              className="input"
              aria-label="Max Specific Energy"
              value={maxSpecificEnergy}
              onChange={(e) => setMaxSpecificEnergy(e.target.value)}
            />
          </FormField>
          <FormField label="Max Product Turbidity (NTU)">
            <input
              type="number"
              step="0.01"
              min="0.01"
              className="input"
              aria-label="Max Product Turbidity"
              value={maxTurbidity}
              onChange={(e) => setMaxTurbidity(e.target.value)}
            />
          </FormField>
          <FormField label="Max Clarifier Loss (%)">
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              className="input"
              aria-label="Max Clarifier Loss Pct"
              value={maxClarifierLoss}
              onChange={(e) => setMaxClarifierLoss(e.target.value)}
            />
          </FormField>
          <FormField label="Max PAC Dose (mg/L at low NTU)">
            <input
              type="number"
              step="0.1"
              min="0.1"
              className="input"
              aria-label="Max PAC Dose"
              value={maxPacDose}
              onChange={(e) => setMaxPacDose(e.target.value)}
            />
          </FormField>
        </div>

        {/* Built-in Meters: Display Names & Serial Numbers */}
        <div className="field-subpanel stack-xs">
          <div>
            <strong className="text-xs">Meters &amp; Serial Numbers (Rename Any Meter)</strong>
            <div className="text-secondary-xs">
              Customize how built-in meters appear across Daily Meters, the PFD diagram, CSV exports, and print reports.
            </div>
          </div>
          <div className="stack-xs">
            {BUILTIN_METER_META.map((meta) => {
              const defLabel = DEFAULT_PAVIA_METER_LABELS[meta.key].label;
              const [serialVal, setSerialVal] = serialGetters[meta.serialStateKey];
              return (
                <div
                  key={meta.key}
                  className="grid-2"
                  style={{ gap: 8, alignItems: 'end', paddingBottom: 6, borderBottom: '1px solid var(--border-light)' }}
                >
                  <FormField label={`${defLabel} (${meta.defaultHint})`}>
                    <input
                      className="input"
                      aria-label={`Meter name for ${defLabel}`}
                      placeholder={defLabel}
                      value={meterLabels[meta.key] ?? ''}
                      onChange={(e) =>
                        setMeterLabels((prev) => ({
                          ...prev,
                          [meta.key]: e.target.value,
                        }))
                      }
                    />
                  </FormField>
                  <FormField label="Serial / Tag #">
                    <input
                      className="input"
                      aria-label={`Serial for ${defLabel}`}
                      placeholder="Optional S/N"
                      value={serialVal}
                      onChange={(e) => setSerialVal(e.target.value)}
                    />
                  </FormField>
                </div>
              );
            })}
          </div>
        </div>

        {/* Custom Metering Points */}
        <div className="field-subpanel stack-xs">
          <div className="row-between-wrap">
            <div>
              <strong className="text-xs">Custom Metering Points ({customMeters.filter((m) => m.isActive).length} active)</strong>
              <div className="text-secondary-xs">
                Add new cumulative meters (branch lines, commercial taps, booster/sub-meters). Archiving preserves historical readings.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setNewMeterOpen((v) => !v)}
            >
              {newMeterOpen ? 'Close Form' : '+ Add Metering Point'}
            </button>
          </div>

          {newMeterOpen && (
            <div className="stack-xs" style={{ padding: 10, borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="form-grid-sm">
                <FormField label="Meter Name *">
                  <input
                    className="input"
                    aria-label="New metering point name"
                    placeholder="e.g. Annex Commercial Tap"
                    value={newMeterName}
                    onChange={(e) => setNewMeterName(e.target.value)}
                  />
                </FormField>
                <FormField label="Unit *">
                  <select
                    className="input"
                    aria-label="New metering point unit"
                    value={newMeterUnit}
                    onChange={(e) => setNewMeterUnit(e.target.value as PaviaCustomMeterUnit)}
                  >
                    <option value="m³">m³ (Cubic Meters)</option>
                    <option value="kWh">kWh</option>
                    <option value="L">L (Liters)</option>
                    <option value="units">units</option>
                  </select>
                </FormField>
                <FormField label="Pipe Size / Location Note">
                  <input
                    className="input"
                    aria-label="New metering point pipe size"
                    placeholder="e.g. 1-in PVC"
                    value={newMeterPipe}
                    onChange={(e) => setNewMeterPipe(e.target.value)}
                  />
                </FormField>
                <FormField label="Serial #">
                  <input
                    className="input"
                    aria-label="New metering point serial"
                    placeholder="Optional S/N"
                    value={newMeterSerial}
                    onChange={(e) => setNewMeterSerial(e.target.value)}
                  />
                </FormField>
              </div>
              <div className="form-grid-sm">
                <FormField label="Process Flow Diagram Placement">
                  <select
                    className="input"
                    aria-label="New metering point PFD stage"
                    value={newMeterStage}
                    onChange={(e) => setNewMeterStage(e.target.value as PaviaCustomMeterPfdStage)}
                  >
                    {PFD_STAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </FormField>
                <div className="stack-xs" style={{ paddingBottom: 4 }}>
                  {newMeterUnit === 'm³' && (
                    <label className="row-xs text-xs" style={{ gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={newMeterDelivered}
                        onChange={(e) => setNewMeterDelivered(e.target.checked)}
                      />
                      <span>Count toward Total Delivered Water</span>
                    </label>
                  )}
                  <label className="row-xs text-xs" style={{ gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={newMeterRequired}
                      onChange={(e) => setNewMeterRequired(e.target.checked)}
                    />
                    <span>Required in Daily Meters</span>
                  </label>
                </div>
              </div>
              <div className="row-end">
                <button type="button" className="btn btn-sm btn-primary" onClick={handleAddCustomMeter}>
                  Add Metering Point
                </button>
              </div>
            </div>
          )}

          {customMeters.length > 0 && (
            <div className="stack-xs">
              {customMeters.map((cm) => (
                <div
                  key={cm.key}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--surface)',
                    border: '1px solid var(--border-light)',
                    opacity: cm.isActive ? 1 : 0.68,
                    display: 'grid',
                    gap: 6,
                  }}
                >
                  <div className="row-between-wrap">
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <strong className="text-xs">{cm.name}</strong>
                      <Badge size="sm" tone={cm.isActive ? 'info' : 'neutral'}>{cm.unit}</Badge>
                      {cm.countAsDelivered && cm.unit === 'm³' && <Badge size="sm" tone="ok">Delivered Water</Badge>}
                      {!cm.isActive && <Badge size="sm" tone="neutral">Archived</Badge>}
                    </div>
                    <button
                      type="button"
                      className="btn btn-xs"
                      onClick={() =>
                        setCustomMeters((prev) =>
                          prev.map((x) => (x.key === cm.key ? { ...x, isActive: !x.isActive } : x)),
                        )
                      }
                    >
                      {cm.isActive ? 'Archive' : 'Restore'}
                    </button>
                  </div>
                  <div className="form-grid-sm">
                    <FormField label="Display Name">
                      <input
                        className="input"
                        aria-label={`Edit name for ${cm.key}`}
                        value={cm.name}
                        onChange={(e) =>
                          setCustomMeters((prev) =>
                            prev.map((x) => (x.key === cm.key ? { ...x, name: e.target.value } : x)),
                          )
                        }
                      />
                    </FormField>
                    <FormField label="Serial #">
                      <input
                        className="input"
                        value={cm.serial ?? ''}
                        placeholder="Optional S/N"
                        onChange={(e) =>
                          setCustomMeters((prev) =>
                            prev.map((x) => (x.key === cm.key ? { ...x, serial: e.target.value } : x)),
                          )
                        }
                      />
                    </FormField>
                    <FormField label="PFD Stage">
                      <select
                        className="input"
                        value={cm.pfdStage ?? 'none'}
                        onChange={(e) =>
                          setCustomMeters((prev) =>
                            prev.map((x) =>
                              x.key === cm.key ? { ...x, pfdStage: e.target.value as PaviaCustomMeterPfdStage } : x,
                            ),
                          )
                        }
                      >
                        {PFD_STAGE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </FormField>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
