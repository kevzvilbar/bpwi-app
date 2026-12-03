'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { Json } from '@/lib/supabase/database.types';
import { currentManilaHHMM } from '@/lib/activity-logger-details';
import { getErrorMessage } from '@/lib/error-utils';
import {
  computeMeterDelta,
  type PaviaDailyReadingRow,
  type PaviaMeterKey,
  type PaviaMeterResetFlags,
} from '@/lib/pavia-plant-ops';
import { AlertBanner, Badge, FormField, Modal } from '@/components/ui';

interface PaviaDailyReadingModalProps {
  open: boolean;
  orgId: string;
  userId: string;
  operatorId: string | null;
  today: string;
  initialDate: string;
  existingReadings: readonly PaviaDailyReadingRow[];
  onClose: () => void;
  onSaved: (row: PaviaDailyReadingRow) => void;
}

interface MeterFieldConfig {
  key: PaviaMeterKey;
  label: string;
  unit: string;
  optional?: boolean;
  helper: string;
}

const METER_CONFIGS: readonly MeterFieldConfig[] = [
  { key: 'power_meter_kwh', label: 'Power Meter Reading *', unit: 'kWh', helper: 'Cumulative electric meter reading' },
  { key: 'intake_raw_m3', label: 'Intake Raw Water Meter *', unit: 'm³', helper: 'Ultrasonic #1 before flocculants / clarifiers' },
  { key: 'pre_mmf_m3', label: 'After Settling / Pre-MMF Water Meter *', unit: 'm³', helper: 'Ultrasonic #2 after Settling Tank 1–2, before MMF' },
  { key: 'post_bf_product_m3', label: 'Post-BF Product Water Meter (optional)', unit: 'm³', optional: true, helper: 'FE meter after BF1–12 entering Product Tanks 1–4' },
  { key: 'distribution_m3', label: 'Distribution Water Meter *', unit: 'm³', helper: 'FE meter out to distribution network' },
  { key: 'free_water_m3', label: 'Free Community Water Meter *', unit: 'm³', helper: 'Outside plant community tap meter' },
];

type MeterStringState = Record<PaviaMeterKey, string>;

const EMPTY_METER_STRINGS: MeterStringState = {
  power_meter_kwh: '',
  intake_raw_m3: '',
  pre_mmf_m3: '',
  post_bf_product_m3: '',
  distribution_m3: '',
  free_water_m3: '',
};

export default function PaviaDailyReadingModal({
  open,
  orgId,
  userId,
  operatorId,
  today,
  initialDate,
  existingReadings,
  onClose,
  onSaved,
}: PaviaDailyReadingModalProps) {
  const [readingDate, setReadingDate] = useState(initialDate || today);
  const [readingTime, setReadingTime] = useState('08:00');
  const [values, setValues] = useState<MeterStringState>(EMPTY_METER_STRINGS);
  const [resetFlags, setResetFlags] = useState<PaviaMeterResetFlags>({});
  const [openResetKey, setOpenResetKey] = useState<PaviaMeterKey | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const existingForDate = useMemo(
    () => existingReadings.find((r) => r.reading_date === readingDate) ?? null,
    [existingReadings, readingDate],
  );

  const priorReading = useMemo(
    () =>
      existingReadings
        .filter((r) => r.reading_date < readingDate)
        .sort((a, b) => b.reading_date.localeCompare(a.reading_date))[0] ?? null,
    [existingReadings, readingDate],
  );

  useEffect(() => {
    if (!open) return;
    setReadingDate(initialDate || today);
  }, [open, initialDate, today]);

  useEffect(() => {
    if (!open) return;
    setErr('');
    setOpenResetKey(null);
    if (existingForDate) {
      setReadingTime(existingForDate.reading_time ? existingForDate.reading_time.slice(0, 5) : currentManilaHHMM());
      setValues({
        power_meter_kwh: String(existingForDate.power_meter_kwh),
        intake_raw_m3: String(existingForDate.intake_raw_m3),
        pre_mmf_m3: String(existingForDate.pre_mmf_m3),
        post_bf_product_m3:
          existingForDate.post_bf_product_m3 !== null && existingForDate.post_bf_product_m3 !== undefined
            ? String(existingForDate.post_bf_product_m3)
            : '',
        distribution_m3: String(existingForDate.distribution_m3),
        free_water_m3: String(existingForDate.free_water_m3),
      });
      setResetFlags(existingForDate.meter_reset_flags ?? {});
      setNotes(existingForDate.notes ?? '');
    } else {
      setReadingTime(currentManilaHHMM());
      setValues(EMPTY_METER_STRINGS);
      setResetFlags({});
      setNotes('');
    }
  }, [open, readingDate, existingForDate]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');

    if (!/^\d{4}-\d{2}-\d{2}$/.test(readingDate)) {
      setErr('Select a valid reading date.');
      return;
    }

    const parsedNums: Partial<Record<PaviaMeterKey, number | null>> = {};
    for (const cfg of METER_CONFIGS) {
      const raw = values[cfg.key].trim();
      if (!raw) {
        if (cfg.optional) {
          parsedNums[cfg.key] = null;
          continue;
        }
        setErr(`Enter ${cfg.label.replace(' *', '')}.`);
        return;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        setErr(`${cfg.label.replace(' *', '')} must be 0 or greater.`);
        return;
      }
      if (priorReading && !resetFlags[cfg.key]?.replaced) {
        const prevVal = priorReading[cfg.key];
        const deltaCheck = computeMeterDelta(prevVal, n, resetFlags[cfg.key]);
        if (deltaCheck.isNegativeAnomaly) {
          setErr(
            `${cfg.label.replace(' *', '')} (${n}) is lower than ${priorReading.reading_date} (${prevVal}). Fix typo or expand "Meter replaced / reset".`,
          );
          return;
        }
      }
      parsedNums[cfg.key] = Math.round(n * 1000) / 1000;
    }

    setBusy(true);
    try {
      const payload = {
        organization_id: orgId,
        reading_date: readingDate,
        reading_time: readingTime || null,
        power_meter_kwh: parsedNums.power_meter_kwh!,
        intake_raw_m3: parsedNums.intake_raw_m3!,
        pre_mmf_m3: parsedNums.pre_mmf_m3!,
        post_bf_product_m3: parsedNums.post_bf_product_m3 ?? null,
        distribution_m3: parsedNums.distribution_m3!,
        free_water_m3: parsedNums.free_water_m3!,
        meter_reset_flags: resetFlags as unknown as Json,
        logged_by: existingForDate?.logged_by ?? (userId || null),
        logged_by_operator_id: existingForDate?.logged_by_operator_id ?? operatorId,
        notes: notes.trim() || null,
      };

      const { data, error } = await supabaseBrowser()
        .from('pavia_plant_daily_readings')
        .upsert(payload, { onConflict: 'organization_id,reading_date' })
        .select('*')
        .single();

      if (error) {
        setErr(error.message);
        return;
      }
      onSaved(data as PaviaDailyReadingRow);
      onClose();
    } catch (ex: unknown) {
      setErr(getErrorMessage(ex, 'Failed to save Pavia Plant daily meter reading.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={existingForDate ? `Edit Pavia Plant Meters (${readingDate})` : 'Log Pavia Plant Daily Meters'}
      titleId="pavia-daily-reading-title"
      subtitle="Daily cumulative readings for power, intake, settling/pre-MMF, post-BF (optional), distribution & free water."
      size="md"
      busy={busy}
      asForm
      onSubmit={handleSubmit}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : existingForDate ? 'Save Meter Update' : 'Save Daily Reading'}
          </button>
        </>
      }
    >
      <div className="stack-sm">
        {err && <AlertBanner tone="danger">{err}</AlertBanner>}

        <div className="form-grid-sm">
          <FormField label="Reading Date *">
            <input
              type="date"
              className="input"
              aria-label="Reading Date"
              value={readingDate}
              max={today}
              onChange={(e) => e.target.value && setReadingDate(e.target.value)}
            />
          </FormField>
          <FormField label="Reading Time (Manila)">
            <input
              type="time"
              className="input"
              aria-label="Reading Time"
              value={readingTime}
              onChange={(e) => setReadingTime(e.target.value)}
            />
          </FormField>
        </div>

        {priorReading ? (
          <div className="text-secondary-xs">
            Previous baseline reading: <strong>{priorReading.reading_date}</strong>. Daily deltas compute automatically below.
          </div>
        ) : (
          <AlertBanner tone="info">
            No earlier baseline reading found before {readingDate}. Saving this reading establishes the starting baseline; tomorrow&apos;s reading will compute daily volumes &amp; kWh.
          </AlertBanner>
        )}

        <div className="stack-xs">
          {METER_CONFIGS.map((cfg) => {
            const prevVal = priorReading ? priorReading[cfg.key] : null;
            const rawVal = values[cfg.key].trim();
            const numVal = rawVal !== '' && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;
            const spec = resetFlags[cfg.key];
            const deltaRes = prevVal !== null && numVal !== null ? computeMeterDelta(prevVal, numVal, spec) : null;
            const showReset = openResetKey === cfg.key || Boolean(spec?.replaced) || Boolean(deltaRes?.isNegativeAnomaly);

            return (
              <div key={cfg.key} className="field-subpanel stack-xs">
                <div className="row-between-wrap">
                  <div>
                    <strong style={{ fontSize: 12.5 }}>{cfg.label}</strong>
                    <div className="text-secondary-xs">{cfg.helper}</div>
                  </div>
                  <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                    {prevVal !== null && prevVal !== undefined && (
                      <Badge tone="neutral" size="sm">
                        Prev: {prevVal} {cfg.unit}
                      </Badge>
                    )}
                    {deltaRes?.delta !== null && deltaRes?.delta !== undefined && (
                      <Badge tone="ok" size="sm">
                        +{deltaRes.delta} {cfg.unit}
                      </Badge>
                    )}
                    {deltaRes?.isNegativeAnomaly && (
                      <Badge tone="danger" size="sm">
                        Lower than prev!
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="row-wrap" style={{ gap: 8, alignItems: 'center' }}>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    className="input"
                    aria-label={cfg.label.replace(' *', '')}
                    placeholder={prevVal != null ? `>= ${prevVal}` : `Enter ${cfg.unit}`}
                    value={values[cfg.key]}
                    onChange={(e) => setValues((prev) => ({ ...prev, [cfg.key]: e.target.value }))}
                    style={{ flex: '1 1 180px' }}
                  />
                  {priorReading && (
                    <button
                      type="button"
                      className="btn-link text-xs"
                      onClick={() => setOpenResetKey((k) => (k === cfg.key ? null : cfg.key))}
                    >
                      {spec?.replaced ? 'Reset active' : 'Meter replaced?'}
                    </button>
                  )}
                </div>

                {showReset && priorReading && (
                  <div className="stack-xs" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
                    <label className="row-xs text-xs font-bold" style={{ gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(spec?.replaced)}
                        onChange={(e) =>
                          setResetFlags((prev) => ({
                            ...prev,
                            [cfg.key]: {
                              ...(prev[cfg.key] ?? {}),
                              replaced: e.target.checked,
                            },
                          }))
                        }
                      />
                      <span>Meter was replaced / rolled over since {priorReading.reading_date}</span>
                    </label>
                    {spec?.replaced && (
                      <div className="form-grid-sm">
                        <FormField label="Old meter final reading">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="input"
                            placeholder={prevVal != null ? String(prevVal) : '0'}
                            value={spec.prevFinalReading ?? ''}
                            onChange={(e) =>
                              setResetFlags((prev) => ({
                                ...prev,
                                [cfg.key]: {
                                  ...(prev[cfg.key] ?? {}),
                                  replaced: true,
                                  prevFinalReading: e.target.value === '' ? null : Number(e.target.value),
                                },
                              }))
                            }
                          />
                        </FormField>
                        <FormField label="New meter start reading">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="input"
                            placeholder="0"
                            value={spec.newStartReading ?? ''}
                            onChange={(e) =>
                              setResetFlags((prev) => ({
                                ...prev,
                                [cfg.key]: {
                                  ...(prev[cfg.key] ?? {}),
                                  replaced: true,
                                  newStartReading: e.target.value === '' ? null : Number(e.target.value),
                                },
                              }))
                            }
                          />
                        </FormField>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <FormField label="Remarks / Plant Notes (optional)">
          <textarea
            className="input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Power outage hours, clarifier desludging, turbidity spike, etc."
          />
        </FormField>
      </div>
    </Modal>
  );
}
