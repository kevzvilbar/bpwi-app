'use client';

import { isPaviaPlantSite } from '@/lib/chemical-dosing';
import { isWakeboardPlantSite } from '@/lib/site-topology';
import SharedMeterFields from './SharedMeterFields';
import WellReadingFields from './WellReadingFields';
import { useEffect } from 'react';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { FormField } from '@/components/ui';
import {
  flowLpsFromFillSeconds,
  FLOW_FILL_LITERS,
  meterVolume,
  pressureDrop,
  resolveFilterBank,
  showsWellPressure,
} from '@/lib/pump-house-readings';

interface Props {
  activityDate?: string;
  editingId?: string;
  meterLocation?: string;
  fields: ActivityDetailFieldsState;
  patch: (updates: Partial<ActivityDetailFieldsState>) => void;
  siteOrWell?: string;
}

function toNum(raw: string): number | null {
  const t = raw.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Pressure (well gauge, filter in/out, bag filter in), flow from fill time, and meter reading with multiplier. */
export function PumpHouseReadings({ fields, patch, siteOrWell, activityDate, editingId, meterLocation }: Props) {
  const bank = resolveFilterBank(siteOrWell);

  // Drop gauges of units the selected site does not have, so a site change never saves stale readings.
  useEffect(() => {
    const keys = Object.keys(fields.filterPressures ?? {});
    const wanted = new Set(bank?.units ?? []);
    if (keys.every((k) => wanted.has(k))) return;
    patch({
      filterPressures: Object.fromEntries(Object.entries(fields.filterPressures).filter(([k]) => wanted.has(k))),
    });
  }, [bank, fields.filterPressures, patch]);

  const setGauge = (unit: string, side: 'inPsi' | 'outPsi', value: string) => {
    const row = fields.filterPressures?.[unit] ?? { inPsi: '', outPsi: '' };
    patch({ filterPressures: { ...fields.filterPressures, [unit]: { ...row, [side]: value } } });
  };

  // The fill test measures one discharge point, so it does not apply to a plant with several metering points.
  const isPlant = isPaviaPlantSite(siteOrWell) || isWakeboardPlantSite(siteOrWell);
  // A figure typed before switching to a plant must not be saved unseen. Saved logs keep theirs.
  useEffect(() => {
    if (isPlant && !editingId && (fields.fillSecondsPer100L || fields.flowLps)) {
      patch({ fillSecondsPer100L: '', flowLps: '' });
    }
  }, [isPlant, editingId, fields.fillSecondsPer100L, fields.flowLps, patch]);

  const computedFlow = flowLpsFromFillSeconds(fields.fillSecondsPer100L);
  const hasSeconds = fields.fillSecondsPer100L.trim() !== '';
  const legacyFlow = !hasSeconds && fields.flowLps.trim() !== '' ? fields.flowLps.trim() : null;
  const volume = meterVolume(fields.totalizerReading, fields.meterMultiplier);
  const multiplier = toNum(fields.meterMultiplier);
  const showVolume = volume !== null && multiplier !== null && multiplier !== 1;

  return (
    <div className="phr">
      <div className="phr-group">
        <div className="phr-title">Pressure</div>
        <div className="field-row">
          {showsWellPressure(siteOrWell, fields.pressurePsi) && (
            <FormField label="Well Pressure (PSI)">
              <input
                className="input tabular-nums"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                aria-label="Well Pressure (PSI)"
                value={fields.pressurePsi}
                onChange={(e) => patch({ pressurePsi: e.target.value })}
              />
            </FormField>
          )}
          {bank && (
            <FormField label="Bag Filter In (PSI)" hint="Optional. No outlet gauge.">
              <input
                className="input tabular-nums"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                aria-label="Bag Filter In (PSI)"
                value={fields.bagFilterInPsi}
                onChange={(e) => patch({ bagFilterInPsi: e.target.value })}
              />
            </FormField>
          )}
        </div>
        {bank && (
          <div className="phr-filters" role="group" aria-label={`${bank.noun} pressure, in and out`}>
            <div className="phr-filter-head" aria-hidden="true">
              <span>{bank.noun}</span>
              <span>In (PSI)</span>
              <span>Out (PSI)</span>
              <span>Drop</span>
            </div>
            {bank.units.map((unit) => {
              const row = fields.filterPressures?.[unit] ?? { inPsi: '', outPsi: '' };
              const inN = toNum(row.inPsi);
              const outN = toNum(row.outPsi);
              const drop = pressureDrop(inN, outN);
              const reversed = drop !== null && drop < 0;
              return (
                <div className="phr-filter-row" key={unit}>
                  <span className="phr-unit">{unit}</span>
                  <input
                    className="input tabular-nums"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.1"
                    aria-label={`${unit} in pressure (PSI)`}
                    value={row.inPsi}
                    onChange={(e) => setGauge(unit, 'inPsi', e.target.value)}
                  />
                  <input
                    className="input tabular-nums"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.1"
                    aria-label={`${unit} out pressure (PSI)`}
                    value={row.outPsi}
                    onChange={(e) => setGauge(unit, 'outPsi', e.target.value)}
                  />
                  <span
                    className={`phr-drop${reversed ? ' phr-drop-warn' : ''}`}
                    aria-label={`${unit} pressure drop`}
                    title={reversed ? 'Out is higher than In. Check the gauges.' : undefined}
                  >
                    {drop === null ? '—' : drop > 0 ? `−${drop}` : drop < 0 ? `+${Math.abs(drop)}` : '0'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {(!isPlant || (editingId && (hasSeconds || fields.flowLps.trim() !== ''))) && <div className="phr-group">
        <div className="phr-title">Flow measurement</div>
        <div className="field-row field-row-pair">
          <FormField label={`Time to fill ${FLOW_FILL_LITERS} L (sec)`}>
            <input
              className="input tabular-nums"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              placeholder="e.g. 12.5"
              aria-label={`Time to fill ${FLOW_FILL_LITERS} L (sec)`}
              value={fields.fillSecondsPer100L}
              onChange={(e) => patch({ fillSecondsPer100L: e.target.value })}
            />
          </FormField>
          <FormField label="Flow (LPS)" hint={`${FLOW_FILL_LITERS} L ÷ seconds`}>
            <div className="input input-readonly tabular-nums" role="textbox" aria-readonly="true" aria-label="Flow (LPS), calculated">
              {computedFlow !== null ? computedFlow : legacyFlow !== null ? `${legacyFlow} (saved)` : '—'}
            </div>
          </FormField>
        </div>
      </div>}
      {activityDate && !isPaviaPlantSite(siteOrWell) && !isWakeboardPlantSite(siteOrWell) ? (
        <WellReadingFields key={meterLocation + ':' + activityDate} date={activityDate} editingId={editingId}
          locationId={meterLocation} fields={fields} patch={patch} />
      ) : activityDate && !(editingId && fields.totalizerReading && !fields.meterId) ? (
        <SharedMeterFields key={siteOrWell} pump date={activityDate} site={siteOrWell} editingId={editingId} fields={fields} patch={patch}/>
      ) : (
      <div className="phr-group">
        <div className="phr-title">Cumulative meter</div>
        <div className="field-row field-row-pair">
          <FormField label="Meter Reading (m³)">
            <input
              className="input tabular-nums"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              aria-label="Meter Reading (m³)"
              value={fields.totalizerReading}
              onChange={(e) => patch({ totalizerReading: e.target.value })}
            />
          </FormField>
          <FormField label="Meter Multiplier (×)" hint="Leave blank if none.">
            <input
              className="input tabular-nums"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="1"
              aria-label="Meter Multiplier (×)"
              value={fields.meterMultiplier}
              onChange={(e) => patch({ meterMultiplier: e.target.value })}
            />
          </FormField>
        </div>
        {showVolume && (
          <div className="phr-note" role="status">
            Cumulative meter volume: {fields.totalizerReading.trim()} × {multiplier} = <strong>{volume} m³</strong>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
