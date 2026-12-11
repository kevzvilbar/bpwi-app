'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import { PAVIA_COST_RATE_COLUMNS } from '@/lib/query-columns';
import { formatPhp, type PaviaCostRateRow } from '@/lib/pavia-plant-ops';
import { AlertBanner, Badge, FormField, Modal } from '@/components/ui';

interface PaviaCostRatesModalProps {
  open: boolean;
  orgId: string;
  today: string;
  rates: readonly PaviaCostRateRow[];
  powerMeterMultiplier?: number;
  unitCostsByCode?: ReadonlyMap<string, number>;
  onOpenPlantSettings?: () => void;
  onClose: () => void;
  onRatesUpdated: (nextRates: PaviaCostRateRow[]) => void;
}

const INVENTORY_COST_ITEMS: ReadonlyArray<{ code: string; label: string; unit: string }> = [
  { code: 'PAC', label: 'PAC', unit: 'kg' },
  { code: 'POLYMER_CATIONIC', label: 'Polymer', unit: 'kg' },
  { code: 'CHLORINE_GRAN', label: 'Cl₂ Gran', unit: 'kg' },
  { code: 'CHLORINE_LIQ', label: 'Cl₂ Liq', unit: 'L' },
  { code: 'CHLORINE_REAGENT', label: 'Cl₂ DPD Reagent', unit: 'pc' },
  { code: 'BAG_FILTER_5UM', label: '5 µm Bag', unit: 'pc' },
  { code: 'DIESEL', label: 'Diesel', unit: 'L' },
];

const NULL_MATERIAL_OVERRIDES = {
  pac_cost_per_kg: null,
  polymer_cost_per_kg: null,
  chlorine_gran_cost_per_kg: null,
  chlorine_liq_cost_per_l: null,
  bag_filter_5um_cost_per_pc: null,
  diesel_cost_per_l: null,
} as const;

function rowHasMaterialOverrides(r: PaviaCostRateRow): boolean {
  return (
    r.pac_cost_per_kg != null ||
    r.polymer_cost_per_kg != null ||
    r.chlorine_gran_cost_per_kg != null ||
    r.chlorine_liq_cost_per_l != null ||
    r.bag_filter_5um_cost_per_pc != null ||
    r.diesel_cost_per_l != null
  );
}

export default function PaviaCostRatesModal({
  open,
  orgId,
  today,
  rates,
  powerMeterMultiplier = 1,
  unitCostsByCode = new Map(),
  onOpenPlantSettings,
  onClose,
  onRatesUpdated,
}: PaviaCostRatesModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [powerRate, setPowerRate] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setEditingId(null);
    setEffectiveDate(today);
    const latest = [...rates].sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0];
    setPowerRate(latest ? String(latest.power_rate_per_kwh) : '0');
    setNotes('');
    setErr('');
  }, [open, today, rates]);

  if (!open) return null;

  const effectiveMultiplier =
    Number.isFinite(Number(powerMeterMultiplier)) && Number(powerMeterMultiplier) > 0
      ? Number(powerMeterMultiplier)
      : 1;

  function loadIntoForm(r: PaviaCostRateRow) {
    setEditingId(r.id);
    setEffectiveDate(r.effective_date);
    setPowerRate(String(r.power_rate_per_kwh));
    setNotes(r.notes ?? '');
    setErr('');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      setErr('Select a valid effective date.');
      return;
    }
    const pRate = Number(powerRate || '0');
    if (!Number.isFinite(pRate) || pRate < 0) {
      setErr('Power tariff (₱/kWh) must be 0 or greater.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        organization_id: orgId,
        effective_date: effectiveDate,
        power_rate_per_kwh: Math.round(pRate * 10000) / 10000,
        power_meter_multiplier: Math.round(effectiveMultiplier * 10000) / 10000,
        ...NULL_MATERIAL_OVERRIDES,
        notes: notes.trim() || null,
      };

      const { data, error } = await supabaseBrowser()
        .from('pavia_plant_cost_rates')
        .upsert(payload, { onConflict: 'organization_id,effective_date' })
        .select(PAVIA_COST_RATE_COLUMNS)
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
      setErr(getErrorMessage(ex, 'Failed to save Pavia Plant power tariff.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleClearLegacyOverrides() {
    const legacyIds = rates.filter(rowHasMaterialOverrides).map((r) => r.id);
    if (legacyIds.length === 0) return;
    setBusy(true);
    setErr('');
    try {
      const { data, error } = await supabaseBrowser()
        .from('pavia_plant_cost_rates')
        .update(NULL_MATERIAL_OVERRIDES)
        .in('id', legacyIds)
        .select(PAVIA_COST_RATE_COLUMNS);

      if (error) {
        setErr(error.message);
        return;
      }

      const updatedById = new Map((data as PaviaCostRateRow[]).map((row) => [row.id, row]));
      onRatesUpdated(
        rates
          .map((row) => updatedById.get(row.id) ?? row)
          .sort((a, b) => b.effective_date.localeCompare(a.effective_date)),
      );
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to clear legacy overrides.'));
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
  const legacyCount = sortedRates.filter(rowHasMaterialOverrides).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pavia Plant Electricity Tariff"
      titleId="pavia-cost-rates-title"
      subtitle="Effective-dated power tariff (₱/kWh). Chemical, 5 µm bag filter, and fuel prices pull automatically from Consumables Inventory (Heads & Admin only)."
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
            {busy ? 'Saving…' : editingId ? 'Update Power Tariff' : 'Save Power Tariff'}
          </button>
        </>
      }
    >
      <div className="stack-sm">
        {err && <AlertBanner tone="danger">{err}</AlertBanner>}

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
        </div>

        <FormField label="Tariff Note (optional)">
          <input
            type="text"
            className="input"
            placeholder="e.g. ILECO I Tariff based on Nov 2026 Bill"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>

        <div className="card card-pad-sm stack-xs" style={{ background: 'var(--surface-muted)' }}>
          <div className="row-between-wrap" style={{ gap: 8 }}>
            <div className="row-xs" style={{ gap: 6 }}>
              <span className="text-secondary-xs font-bold">Power Meter Multiplier (CT/PT):</span>
              <Badge tone="info" size="sm">×{effectiveMultiplier}</Badge>
            </div>
            {onOpenPlantSettings && (
              <button type="button" className="btn btn-xs" onClick={onOpenPlantSettings}>
                Edit in Plant Settings
              </button>
            )}
          </div>

          <div className="row-between-wrap" style={{ gap: 8 }}>
            <span className="text-secondary-xs font-bold">Consumables Inventory Unit Costs (Live):</span>
            <Link href="/inventory" className="btn btn-xs" onClick={onClose}>
              Edit in Inventory ↗
            </Link>
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {INVENTORY_COST_ITEMS.map((item) => {
              const cost = unitCostsByCode.get(item.code) ?? 0;
              return (
                <Badge key={item.code} tone={cost > 0 ? 'neutral' : 'warn'} size="sm">
                  {item.label}: {formatPhp(cost)}/{item.unit}
                </Badge>
              );
            })}
          </div>
        </div>

        {legacyCount > 0 && (
          <AlertBanner tone="warn">
            <div className="row-between-wrap" style={{ gap: 8 }}>
              <span className="text-xs">
                {legacyCount} saved rate {legacyCount === 1 ? 'entry still has' : 'entries still have'} static material overrides that block Consumables Inventory prices.
              </span>
              <button
                type="button"
                className="btn btn-xs"
                disabled={busy}
                onClick={() => void handleClearLegacyOverrides()}
              >
                Clear Legacy Overrides
              </button>
            </div>
          </AlertBanner>
        )}

        {sortedRates.length > 0 && (
          <div className="stack-xs" style={{ marginTop: 4 }}>
            <strong className="text-xs">Effective Tariff History</strong>
            <div className="scroll-x">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Effective</th>
                    <th>Power Tariff</th>
                    <th>Note / Source</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRates.map((r) => {
                    const hasLegacy = rowHasMaterialOverrides(r);
                    return (
                      <tr key={r.id}>
                        <td className="tabular-nums">{r.effective_date}</td>
                        <td className="tabular-nums">{formatPhp(Number(r.power_rate_per_kwh))}/kWh</td>
                        <td className="text-secondary-xs">
                          <div className="row-wrap" style={{ gap: 6 }}>
                            <span>{r.notes || 'Uses Consumables Inventory'}</span>
                            {hasLegacy && <Badge tone="warn" size="sm">Legacy overrides</Badge>}
                          </div>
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
