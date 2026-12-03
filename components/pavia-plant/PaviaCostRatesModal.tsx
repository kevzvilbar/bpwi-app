'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import { formatPhp, type PaviaCostRateRow } from '@/lib/pavia-plant-ops';
import { AlertBanner, FormField, Modal } from '@/components/ui';

interface PaviaCostRatesModalProps {
  open: boolean;
  orgId: string;
  today: string;
  rates: readonly PaviaCostRateRow[];
  onClose: () => void;
  onRatesUpdated: (nextRates: PaviaCostRateRow[]) => void;
}

export default function PaviaCostRatesModal({
  open,
  orgId,
  today,
  rates,
  onClose,
  onRatesUpdated,
}: PaviaCostRatesModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [powerRate, setPowerRate] = useState('');
  const [powerMultiplier, setPowerMultiplier] = useState('1');
  const [pacCost, setPacCost] = useState('');
  const [polymerCost, setPolymerCost] = useState('');
  const [chlorineGranCost, setChlorineGranCost] = useState('');
  const [chlorineLiqCost, setChlorineLiqCost] = useState('');
  const [bagFilterCost, setBagFilterCost] = useState('');
  const [dieselCost, setDieselCost] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setEditingId(null);
    setEffectiveDate(today);
    const latest = [...rates].sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0];
    setPowerRate(latest ? String(latest.power_rate_per_kwh) : '0');
    setPowerMultiplier(latest ? String(latest.power_meter_multiplier) : '1');
    setPacCost(latest?.pac_cost_per_kg != null ? String(latest.pac_cost_per_kg) : '');
    setPolymerCost(latest?.polymer_cost_per_kg != null ? String(latest.polymer_cost_per_kg) : '');
    setChlorineGranCost(latest?.chlorine_gran_cost_per_kg != null ? String(latest.chlorine_gran_cost_per_kg) : '');
    setChlorineLiqCost(latest?.chlorine_liq_cost_per_l != null ? String(latest.chlorine_liq_cost_per_l) : '');
    setBagFilterCost(latest?.bag_filter_5um_cost_per_pc != null ? String(latest.bag_filter_5um_cost_per_pc) : '');
    setDieselCost(latest?.diesel_cost_per_l != null ? String(latest.diesel_cost_per_l) : '');
    setNotes('');
    setErr('');
  }, [open, today, rates]);

  if (!open) return null;

  function loadIntoForm(r: PaviaCostRateRow) {
    setEditingId(r.id);
    setEffectiveDate(r.effective_date);
    setPowerRate(String(r.power_rate_per_kwh));
    setPowerMultiplier(String(r.power_meter_multiplier));
    setPacCost(r.pac_cost_per_kg != null ? String(r.pac_cost_per_kg) : '');
    setPolymerCost(r.polymer_cost_per_kg != null ? String(r.polymer_cost_per_kg) : '');
    setChlorineGranCost(r.chlorine_gran_cost_per_kg != null ? String(r.chlorine_gran_cost_per_kg) : '');
    setChlorineLiqCost(r.chlorine_liq_cost_per_l != null ? String(r.chlorine_liq_cost_per_l) : '');
    setBagFilterCost(r.bag_filter_5um_cost_per_pc != null ? String(r.bag_filter_5um_cost_per_pc) : '');
    setDieselCost(r.diesel_cost_per_l != null ? String(r.diesel_cost_per_l) : '');
    setNotes(r.notes ?? '');
    setErr('');
  }

  function optCost(raw: string): number | null {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 10000) / 10000 : NaN;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      setErr('Select a valid effective date.');
      return;
    }
    const pRate = Number(powerRate || '0');
    const pMult = Number(powerMultiplier || '1');
    if (!Number.isFinite(pRate) || pRate < 0) {
      setErr('Power tariff (₱/kWh) must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(pMult) || pMult <= 0) {
      setErr('Power meter multiplier must be greater than 0.');
      return;
    }

    const pacN = optCost(pacCost);
    const polyN = optCost(polymerCost);
    const clGranN = optCost(chlorineGranCost);
    const clLiqN = optCost(chlorineLiqCost);
    const bfN = optCost(bagFilterCost);
    const dieselN = optCost(dieselCost);
    if ([pacN, polyN, clGranN, clLiqN, bfN, dieselN].some((v) => v !== null && Number.isNaN(v))) {
      setErr('Optional unit cost overrides must be 0 or greater (or left blank to use Inventory unit costs).');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        organization_id: orgId,
        effective_date: effectiveDate,
        power_rate_per_kwh: Math.round(pRate * 10000) / 10000,
        power_meter_multiplier: Math.round(pMult * 10000) / 10000,
        pac_cost_per_kg: pacN,
        polymer_cost_per_kg: polyN,
        chlorine_gran_cost_per_kg: clGranN,
        chlorine_liq_cost_per_l: clLiqN,
        bag_filter_5um_cost_per_pc: bfN,
        diesel_cost_per_l: dieselN,
        notes: notes.trim() || null,
      };

      const { data, error } = await supabaseBrowser()
        .from('pavia_plant_cost_rates')
        .upsert(payload, { onConflict: 'organization_id,effective_date' })
        .select('*')
        .single();

      if (error) {
        setErr(error.message);
        return;
      }

      const saved = data as PaviaCostRateRow;
      const filtered = rates.filter((r) => r.id !== saved.id && r.effective_date !== saved.effective_date);
      onRatesUpdated([...filtered, saved].sort((a, b) => b.effective_date.localeCompare(a.effective_date)));
      setEditingId(null);
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to save Pavia Plant cost rates.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setErr('');
    try {
      const { error } = await supabaseBrowser().from('pavia_plant_cost_rates').delete().eq('id', id);
      if (error) {
        setErr(error.message);
        return;
      }
      onRatesUpdated(rates.filter((r) => r.id !== id));
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to delete cost rate entry.'));
    } finally {
      setBusy(false);
    }
  }

  const sortedRates = [...rates].sort((a, b) => b.effective_date.localeCompare(a.effective_date));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pavia Plant Tariff & Cost Rates"
      titleId="pavia-cost-rates-title"
      subtitle="Effective-dated power tariff, CT/PT multiplier, and optional chemical / 5 µm bag filter cost overrides (Heads & Admin only)."
      size="md"
      busy={busy}
      asForm
      onSubmit={handleSave}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Close
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : editingId ? 'Update Effective Rate' : 'Save Effective Rate'}
          </button>
        </>
      }
    >
      <div className="stack-sm">
        {err && <AlertBanner tone="danger">{err}</AlertBanner>}

        <div className="text-secondary-xs">
          Leave any chemical or 5 µm bag filter cost blank to automatically use its Unit Cost set in{' '}
          <strong>Consumables Inventory</strong>. Adding a new effective date preserves historical monthly cost reports.
        </div>

        <div className="form-grid-sm">
          <FormField label="Effective Date *">
            <input
              type="date"
              className="input"
              aria-label="Effective Date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
            />
          </FormField>
          <FormField label="Power Tariff (₱ / kWh) *">
            <input
              type="number"
              step="0.0001"
              min="0"
              className="input"
              aria-label="Power Tariff (PHP/kWh)"
              value={powerRate}
              onChange={(e) => setPowerRate(e.target.value)}
            />
          </FormField>
          <FormField label="Power Meter Multiplier *">
            <input
              type="number"
              step="0.0001"
              min="0.0001"
              className="input"
              aria-label="Power Meter Multiplier"
              value={powerMultiplier}
              onChange={(e) => setPowerMultiplier(e.target.value)}
            />
          </FormField>
        </div>

        <div className="form-grid-sm">
          <FormField label="PAC Override (₱ / kg)">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              placeholder="Use Inventory cost"
              value={pacCost}
              onChange={(e) => setPacCost(e.target.value)}
            />
          </FormField>
          <FormField label="Polymer Override (₱ / kg)">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              placeholder="Use Inventory cost"
              value={polymerCost}
              onChange={(e) => setPolymerCost(e.target.value)}
            />
          </FormField>
          <FormField label="Chlorine Granules (₱ / kg)">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              placeholder="Use Inventory cost"
              value={chlorineGranCost}
              onChange={(e) => setChlorineGranCost(e.target.value)}
            />
          </FormField>
          <FormField label="Chlorine Liquid (₱ / L)">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              placeholder="Use Inventory cost"
              value={chlorineLiqCost}
              onChange={(e) => setChlorineLiqCost(e.target.value)}
            />
          </FormField>
          <FormField label="Bag Filter 5 µm (₱ / pc)">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              placeholder="Use Inventory cost"
              value={bagFilterCost}
              onChange={(e) => setBagFilterCost(e.target.value)}
            />
          </FormField>
          <FormField label="Genset Diesel Override (₱ / L)">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              aria-label="Genset Diesel Override (PHP/L)"
              placeholder="Use Inventory DIESEL cost"
              value={dieselCost}
              onChange={(e) => setDieselCost(e.target.value)}
            />
          </FormField>
        </div>

        <FormField label="Tariff Note (optional)">
          <input
            type="text"
            className="input"
            placeholder="e.g. Dec 2026 MORE Power generation charge update"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>

        {sortedRates.length > 0 && (
          <div className="stack-xs" style={{ marginTop: 6 }}>
            <strong className="text-xs">Effective Rate History</strong>
            <div className="scroll-x">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Effective</th>
                    <th>Power</th>
                    <th>Mult</th>
                    <th>PAC/Poly/Cl₂/Bag</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRates.map((r) => (
                    <tr key={r.id}>
                      <td className="tabular-nums">{r.effective_date}</td>
                      <td className="tabular-nums">{formatPhp(Number(r.power_rate_per_kwh))}/kWh</td>
                      <td className="tabular-nums">×{Number(r.power_meter_multiplier)}</td>
                      <td className="text-secondary-xs">
                        {[
                          r.pac_cost_per_kg != null ? `PAC ${formatPhp(Number(r.pac_cost_per_kg))}` : null,
                          r.polymer_cost_per_kg != null ? `Poly ${formatPhp(Number(r.polymer_cost_per_kg))}` : null,
                          r.chlorine_gran_cost_per_kg != null ? `Cl₂ ${formatPhp(Number(r.chlorine_gran_cost_per_kg))}` : null,
                          r.bag_filter_5um_cost_per_pc != null ? `5µm ${formatPhp(Number(r.bag_filter_5um_cost_per_pc))}` : null,
                          r.diesel_cost_per_l != null ? `Diesel ${formatPhp(Number(r.diesel_cost_per_l))}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Uses Inventory costs'}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn btn-sm" onClick={() => loadIntoForm(r)}>
                          Edit
                        </button>{' '}
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={busy}
                          onClick={() => void handleDelete(r.id)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
