'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import {
  DEFAULT_PAVIA_PLANT_CONFIG,
  type PaviaPlantConfigRow,
} from '@/lib/pavia-plant-ops';
import { AlertBanner, FormField, Modal } from '@/components/ui';

interface PaviaPlantConfigModalProps {
  open: boolean;
  orgId: string;
  config: PaviaPlantConfigRow;
  onClose: () => void;
  onSaved: (nextConfig: PaviaPlantConfigRow) => void;
}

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
  const [distSerial, setDistSerial] = useState('');
  const [freeSerial, setFreeSerial] = useState('');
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
    setDistSerial(c.distribution_meter_serial ?? '');
    setFreeSerial(c.free_water_meter_serial ?? '');
    setErr('');
  }, [open, config]);

  if (!open) return null;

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

    setBusy(true);
    try {
      const payload = {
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

      const { data, error } = await supabaseBrowser()
        .from('pavia_plant_config')
        .upsert(payload, { onConflict: 'organization_id' })
        .select('*')
        .single();

      if (error) {
        setErr(error.message);
        return;
      }

      onSaved(data as PaviaPlantConfigRow);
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
      subtitle="Shared across operators and heads (no ₱ prices): Power Meter Multiplier, daily cutoff, alert thresholds, and meter serials."
      size="md"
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

        <strong className="text-xs">Meter Serial Numbers (optional reference)</strong>
        <div className="form-grid-sm">
          <FormField label="Power Meter Serial">
            <input className="input" value={powerSerial} onChange={(e) => setPowerSerial(e.target.value)} placeholder="e.g. PWR-001" />
          </FormField>
          <FormField label="Intake Ultrasonic Serial">
            <input className="input" value={intakeSerial} onChange={(e) => setIntakeSerial(e.target.value)} placeholder="e.g. US-RAW-01" />
          </FormField>
          <FormField label="Pre-MMF Ultrasonic Serial">
            <input className="input" value={preMmfSerial} onChange={(e) => setPreMmfSerial(e.target.value)} placeholder="e.g. US-MMF-02" />
          </FormField>
          <FormField label="Post-BF FE Serial">
            <input className="input" value={postBfSerial} onChange={(e) => setPostBfSerial(e.target.value)} placeholder="Optional FE" />
          </FormField>
          <FormField label="Distribution FE Serial">
            <input className="input" value={distSerial} onChange={(e) => setDistSerial(e.target.value)} placeholder="e.g. FE-DIST-01" />
          </FormField>
          <FormField label="Free Community Meter Serial">
            <input className="input" value={freeSerial} onChange={(e) => setFreeSerial(e.target.value)} placeholder="e.g. FREE-01" />
          </FormField>
        </div>
      </div>
    </Modal>
  );
}
