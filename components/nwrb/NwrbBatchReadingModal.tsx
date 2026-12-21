'use client';

import { useMemo, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import {
  computeMonthlyConsumption,
  NWRB_MONTH_NAMES,
  type NwrbMeterReplacementRow,
  type NwrbMonthlyReadingRow,
  type NwrbSourceRow,
} from '@/lib/nwrb-extraction';
import { upsertNwrbMonthlyReadings } from '@/lib/nwrb-api';
import { Modal } from '@/components/ui';

export interface NwrbBatchReadingModalProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  userId: string;
  year: number;
  defaultMonth: number;
  sources: NwrbSourceRow[];
  readings: NwrbMonthlyReadingRow[];
  replacements: NwrbMeterReplacementRow[];
  initialSourceId?: string | null;
  onSaved: () => void;
}

interface DraftRow {
  initialStr: string;
  finalStr: string;
  directStr: string;
  notes: string;
}

function numToInput(n: number | null | undefined): string {
  return n !== null && n !== undefined && Number.isFinite(n) ? String(n) : '';
}

function parseNum(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : NaN;
}

export default function NwrbBatchReadingModal({
  open,
  onClose,
  orgId,
  userId,
  year,
  defaultMonth,
  sources,
  readings,
  replacements,
  initialSourceId = null,
  onSaved,
}: NwrbBatchReadingModalProps) {
  const [selectedMonth, setSelectedMonth] = useState<number>(defaultMonth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const buildInitialDrafts = (m: number): Record<string, DraftRow> => {
    const prevY = m === 1 ? year - 1 : year;
    const prevM = m === 1 ? 12 : m - 1;
    const map: Record<string, DraftRow> = {};
    for (const s of sources) {
      const existing = readings.find(
        (r) => r.source_id === s.id && r.reading_year === year && r.reading_month === m,
      );
      const prior = readings.find(
        (r) => r.source_id === s.id && r.reading_year === prevY && r.reading_month === prevM,
      );
      const carryInitial = existing?.initial_m3 ?? prior?.final_m3 ?? null;
      map[s.id] = {
        initialStr: numToInput(carryInitial),
        finalStr: numToInput(existing?.final_m3),
        directStr:
          existing?.final_m3 == null && existing?.consumption_m3 != null
            ? numToInput(existing.consumption_m3)
            : '',
        notes: existing?.notes ?? '',
      };
    }
    return map;
  };

  const [drafts, setDrafts] = useState<Record<string, DraftRow>>(() => buildInitialDrafts(defaultMonth));

  const visibleSources = useMemo(() => {
    const active = sources.filter((s) => s.is_active);
    if (!initialSourceId) return active;
    const target = active.find((s) => s.id === initialSourceId);
    return target ? [target, ...active.filter((s) => s.id !== initialSourceId)] : active;
  }, [initialSourceId, sources]);

  function switchMonth(m: number) {
    setSelectedMonth(m);
    setDrafts(buildInitialDrafts(m));
    setError('');
  }

  function patchRow(sourceId: string, patch: Partial<DraftRow>) {
    setDrafts((prev) => ({
      ...prev,
      [sourceId]: { ...(prev[sourceId] ?? { initialStr: '', finalStr: '', directStr: '', notes: '' }), ...patch },
    }));
  }

  const automatic = (id: string) => readings.find(r => r.source_id === id && r.reading_year === year &&
    r.reading_month === selectedMonth && r.data_source === 'well_auto');

  async function handleSaveAll() {
    setError('');
    const upserts: Database['public']['Tables']['nwrb_monthly_readings']['Insert'][] = [];
    const lastDay = new Date(Date.UTC(year, selectedMonth, 0)).getUTCDate();
    const defaultReadingDate = `${year}-${String(selectedMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const ymPrefix = `${year}-${String(selectedMonth).padStart(2, '0')}`;

    for (const src of visibleSources) {
      if (automatic(src.id)) continue;
      const row = drafts[src.id];
      if (!row) continue;
      const initVal = parseNum(row.initialStr);
      const finVal = parseNum(row.finalStr);
      const dirVal = parseNum(row.directStr);

      if (Number.isNaN(initVal) || Number.isNaN(finVal) || Number.isNaN(dirVal)) {
        setError(`Invalid negative or non-numeric reading on ${src.source_name}.`);
        return;
      }
      if (initVal === null && finVal === null && dirVal === null) {
        continue;
      }

      const monthReps = replacements.filter(
        (rep) => rep.source_id === src.id && rep.date_replaced.startsWith(ymPrefix),
      );
      const comp = computeMonthlyConsumption({
        initialM3: initVal,
        finalM3: finVal,
        directConsumptionM3: dirVal,
        replacementsInMonth: monthReps,
      });

      if (comp.hasWarning) {
        setError(
          `${src.source_name}: Final reading is lower than Initial without a matching meter swap (or log a direct Consumption).`,
        );
        return;
      }

      upserts.push({
        organization_id: orgId,
        source_id: src.id,
        reading_year: year,
        reading_month: selectedMonth,
        reading_date: defaultReadingDate,
        initial_m3: initVal,
        final_m3: finVal,
        consumption_m3: comp.consumptionM3,
        data_source: 'manual',
        notes: row.notes.trim() || null,
        logged_by: userId || null,
        updated_at: new Date().toISOString(),
      });
    }

    if (upserts.length === 0) {
      setError('Enter at least one Final Reading or Direct Consumption before saving.');
      return;
    }

    setBusy(true);
    const { error: upErr } = await upsertNwrbMonthlyReadings(
      supabaseBrowser,
      upserts,
      'Failed to save monthly NWRB readings.',
    );
    setBusy(false);
    if (upErr) {
      setError(upErr);
      return;
    }
    onSaved();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      size="lg"
      title={`Monthly Extraction Entry — ${NWRB_MONTH_NAMES[selectedMonth - 1]} ${year}`}
      subtitle="Enter End-of-Month Initial / Final dial readings (m³) or Direct Consumption for NWRB reporting"
      titleId="nwrb-batch-reading-title"
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSaveAll()}>
            {busy ? 'Saving…' : 'Save Month Readings'}
          </button>
        </>
      }
    >
      <div className="stack-sm">
        <div className="row-between-wrap u-gap-8px">
          <label className="row-xs" style={{ gap: 8, fontSize: 13, fontWeight: 600 }}>
            <span>Month ({year}):</span>
            <select
              className="input"
              aria-label="Select NWRB month"
              value={String(selectedMonth)}
              onChange={(e) => switchMonth(Number(e.target.value))}
            >
              {NWRB_MONTH_NAMES.map((label, idx) => (
                <option key={label} value={String(idx + 1)}>
                  {label} {year}
                </option>
              ))}
            </select>
          </label>
          <span className="text-secondary-xs">
            Initial auto-fills from previous month&apos;s Final reading when available.
          </span>
        </div>

        {error && (
          <div className="alert-banner alert-danger" role="alert">
            {error}
          </div>
        )}

        <div className="responsive-table-wrap">
          <table className="ui-datatable u-width-100">
            <thead>
              <tr>
                <th>Source</th>
                <th>Initial (m³)</th>
                <th>Final (m³)</th>
                <th>Direct Consumption (m³)</th>
                <th>Preview</th>
              </tr>
            </thead>
            <tbody>
              {visibleSources.map((src) => {
                const auto = automatic(src.id);
                if (auto) return <tr key={src.id}><td>{src.source_name}</td><td>{auto.initial_m3}</td><td>{auto.final_m3}</td>
                  <td>{auto.consumption_m3}</td><td>Daily register · automatic</td></tr>;
                const row = drafts[src.id] ?? { initialStr: '', finalStr: '', directStr: '', notes: '' };
                const initVal = parseNum(row.initialStr);
                const finVal = parseNum(row.finalStr);
                const dirVal = parseNum(row.directStr);
                const ymPrefix = `${year}-${String(selectedMonth).padStart(2, '0')}`;
                const monthReps = replacements.filter(
                  (rep) => rep.source_id === src.id && rep.date_replaced.startsWith(ymPrefix),
                );
                const preview =
                  !Number.isNaN(initVal) && !Number.isNaN(finVal) && !Number.isNaN(dirVal)
                    ? computeMonthlyConsumption({
                        initialM3: initVal,
                        finalM3: finVal,
                        directConsumptionM3: dirVal,
                        replacementsInMonth: monthReps,
                      })
                    : null;

                return (
                  <tr key={src.id}>
                    <td>
                      <div className="font-bold text-sm">{src.source_name}</div>
                      <div className="text-secondary-xs">
                        {src.source_kind === 'surfacewater' ? 'Plant' : 'Well'}
                        {src.meter_serial_no ? ` · SN ${src.meter_serial_no}` : ''}
                      </div>
                    </td>
                    <td>
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`${src.source_name} initial reading`}
                        value={row.initialStr}
                        onChange={(e) => patchRow(src.id, { initialStr: e.target.value })}
                        placeholder="Initial"
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`${src.source_name} final reading`}
                        value={row.finalStr}
                        onChange={(e) => patchRow(src.id, { finalStr: e.target.value })}
                        placeholder="Final"
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`${src.source_name} direct consumption`}
                        value={row.directStr}
                        onChange={(e) => patchRow(src.id, { directStr: e.target.value })}
                        placeholder="If no dial"
                      />
                    </td>
                    <td className="tabular-nums font-bold">
                      {preview?.hasWarning ? (
                        <span className="u-color-var-danger-fg">Check</span>
                      ) : preview?.consumptionM3 !== null && preview?.consumptionM3 !== undefined ? (
                        `${preview.consumptionM3.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })} m³`
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
