'use client';

import type { Dispatch, SetStateAction } from 'react';
import {
  computeMeterDelta,
  resolvePaviaMeterLabel,
  type PaviaCustomMeterDef,
  type PaviaDailyReadingRow,
  type PaviaMeterKey,
  type PaviaMeterResetFlags,
  type PaviaPlantConfigRow,
} from '@/lib/pavia-plant-ops';
import type { PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';
import { Badge, FormField } from '@/components/ui';
import PaviaMeterRemarkResetHint from '@/components/pavia-plant/PaviaMeterRemarkResetHint';

export interface MeterFieldConfig {
  key: PaviaMeterKey;
  serialKey?: keyof PaviaPlantConfigRow;
  label: string;
  unit: string;
  optional?: boolean;
  helper: string;
}

export const METER_CONFIGS: readonly MeterFieldConfig[] = [
  { key: 'power_meter_kwh', serialKey: 'power_meter_serial', label: 'Power Meter Reading *', unit: 'kWh', helper: 'Cumulative electric meter reading' },
  { key: 'intake_raw_m3', serialKey: 'intake_meter_serial', label: 'Intake Raw Water Meter *', unit: 'm³', helper: 'Ultrasonic #1 before flocculants / clarifiers' },
  { key: 'pre_mmf_m3', serialKey: 'pre_mmf_meter_serial', label: 'After Settling / Pre-MMF Water Meter *', unit: 'm³', helper: 'Ultrasonic #2 after Settling Tank 1–2, before MMF' },
  { key: 'post_bf_product_m3', serialKey: 'post_bf_meter_serial', label: 'Post-BF Product Water Meter (optional)', unit: 'm³', optional: true, helper: 'FE meter after BF1–12 entering Product Tanks 1–4' },
  { key: 'belcy_commercial_m3', serialKey: 'belcy_meter_serial', label: 'Belcy Bldg. Meter (1" Commercial) (optional)', unit: 'm³', optional: true, helper: '1" commercial tap after Product Tanks 1–4, before Mother / Distribution meter' },
  { key: 'distribution_m3', serialKey: 'distribution_meter_serial', label: 'Distribution Water Meter *', unit: 'm³', helper: 'Mother / FE meter out to distribution network' },
  { key: 'free_water_m3', serialKey: 'free_water_meter_serial', label: 'Free Community Water Meter *', unit: 'm³', helper: 'Outside plant community tap meter' },
];

export type MeterStringState = Record<PaviaMeterKey, string>;

export const EMPTY_METER_STRINGS: MeterStringState = {
  power_meter_kwh: '',
  intake_raw_m3: '',
  pre_mmf_m3: '',
  post_bf_product_m3: '',
  belcy_commercial_m3: '',
  distribution_m3: '',
  free_water_m3: '',
};

export interface PaviaMeterInputsSectionProps {
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  priorReading: PaviaDailyReadingRow | null;
  values: MeterStringState;
  setValues: Dispatch<SetStateAction<MeterStringState>>;
  activeCustomMeters: readonly PaviaCustomMeterDef[];
  customValues: Record<string, string>;
  setCustomValues: Dispatch<SetStateAction<Record<string, string>>>;
  resetFlags: PaviaMeterResetFlags;
  setResetFlags: Dispatch<SetStateAction<PaviaMeterResetFlags>>;
  openResetKey: string | null;
  setOpenResetKey: Dispatch<SetStateAction<string | null>>;
  openRemarksByMeter?: ReadonlyMap<string, PaviaMeterRemarkRow>;
}

export default function PaviaMeterInputsSection({
  plantConfig,
  priorReading,
  values,
  setValues,
  activeCustomMeters,
  customValues,
  setCustomValues,
  resetFlags,
  setResetFlags,
  openResetKey,
  setOpenResetKey,
  openRemarksByMeter,
}: PaviaMeterInputsSectionProps) {
  return (
    <div className="stack-xs">
      {METER_CONFIGS.map((cfg) => {
        const customLabel = resolvePaviaMeterLabel(plantConfig, cfg.key);
        const displayLabel = cfg.optional ? `${customLabel} (optional)` : `${customLabel} *`;
        const prevVal = priorReading ? priorReading[cfg.key] : null;
        const rawVal = values[cfg.key].trim();
        const numVal = rawVal !== '' && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;
        const spec = resetFlags[cfg.key];
        const deltaRes = prevVal !== null && numVal !== null ? computeMeterDelta(prevVal, numVal, spec) : null;
        const showReset = openResetKey === cfg.key || Boolean(spec?.replaced) || Boolean(deltaRes?.isNegativeAnomaly);
        const serial = cfg.serialKey && plantConfig?.[cfg.serialKey] ? String(plantConfig[cfg.serialKey]) : null;

        return (
          <div key={cfg.key} className="field-subpanel stack-xs">
            <div className="row-between-wrap">
              <div>
                <strong style={{ fontSize: 12.5 }}>{displayLabel}</strong>
                <div className="text-secondary-xs">
                  {cfg.helper}
                  {serial ? ` · S/N: ${serial}` : ''}
                </div>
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
                aria-label={customLabel}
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

            <PaviaMeterRemarkResetHint remark={openRemarksByMeter?.get(cfg.key)} replaced={Boolean(spec?.replaced)} />
            {showReset && priorReading && (
              <div className="stack-xs" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
                <label className="row-xs text-xs font-bold" style={{ gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(spec?.replaced)}
                    onChange={(e) => setResetFlags((prev) => ({ ...prev, [cfg.key]: { ...(prev[cfg.key] ?? {}), replaced: e.target.checked } }))}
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

      {activeCustomMeters.map((cm) => {
        const prevVal = priorReading?.custom_meter_readings?.[cm.key] ?? null;
        const rawVal = (customValues[cm.key] ?? '').trim();
        const numVal = rawVal !== '' && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;
        const spec = resetFlags[cm.key];
        const deltaRes = prevVal !== null && prevVal !== undefined && numVal !== null ? computeMeterDelta(prevVal, numVal, spec) : null;
        const showReset = openResetKey === cm.key || Boolean(spec?.replaced) || Boolean(deltaRes?.isNegativeAnomaly);
        const helperParts = [
          cm.pipeSize ? cm.pipeSize : null,
          cm.countAsDelivered && cm.unit === 'm³' ? 'Counted in Total Delivered' : null,
          cm.serial ? `S/N: ${cm.serial}` : null,
        ].filter(Boolean);

        return (
          <div key={cm.key} className="field-subpanel stack-xs">
            <div className="row-between-wrap">
              <div>
                <strong style={{ fontSize: 12.5 }}>
                  {cm.name} {cm.isRequired ? '*' : '(optional)'}
                </strong>
                {helperParts.length > 0 && (
                  <div className="text-secondary-xs">{helperParts.join(' · ')}</div>
                )}
              </div>
              <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                {prevVal !== null && prevVal !== undefined && (
                  <Badge tone="neutral" size="sm">
                    Prev: {prevVal} {cm.unit}
                  </Badge>
                )}
                {deltaRes?.delta !== null && deltaRes?.delta !== undefined && (
                  <Badge tone="ok" size="sm">
                    +{deltaRes.delta} {cm.unit}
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
                aria-label={cm.name}
                placeholder={prevVal != null ? `>= ${prevVal}` : `Enter ${cm.unit}`}
                value={customValues[cm.key] ?? ''}
                onChange={(e) => setCustomValues((prev) => ({ ...prev, [cm.key]: e.target.value }))}
                style={{ flex: '1 1 180px' }}
              />
              {priorReading && (
                <button
                  type="button"
                  className="btn-link text-xs"
                  onClick={() => setOpenResetKey((k) => (k === cm.key ? null : cm.key))}
                >
                  {spec?.replaced ? 'Reset active' : 'Meter replaced?'}
                </button>
              )}
            </div>

            <PaviaMeterRemarkResetHint remark={openRemarksByMeter?.get(cm.key)} replaced={Boolean(spec?.replaced)} />
            {showReset && priorReading && (
              <div className="stack-xs" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
                <label className="row-xs text-xs font-bold" style={{ gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(spec?.replaced)}
                    onChange={(e) => setResetFlags((prev) => ({ ...prev, [cm.key]: { ...(prev[cm.key] ?? {}), replaced: e.target.checked } }))}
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
                            [cm.key]: {
                              ...(prev[cm.key] ?? {}),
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
                            [cm.key]: {
                              ...(prev[cm.key] ?? {}),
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
  );
}
