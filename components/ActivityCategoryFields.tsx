'use client';

import type { MutableRefObject } from 'react';
import type { computeMeterTestResult } from '@/lib/activity-types';
import {
  isMeterFieldActivity,
  isMeterServiceActivity,
  type ActivityDetailFieldsState,
} from '@/lib/activity-logger-details';
import {
  BACKWASH_CONTAINER_PRESETS_L,
  BACKWASH_DISCHARGE_COEFF_PRESETS,
  BACKWASH_FLOW_UNIT_OPTIONS,
  BACKWASH_PIPE_BORE_PRESETS_MM,
  BACKWASH_VOLUME_MODE_OPTIONS,
  computeBackwashVolume,
  isEstimatedBackwashMode,
  type BackwashFlowUnit,
  type BackwashVolumeMode,
} from '@/lib/backwash-volume';
import WellPulloutFields from '@/components/WellPulloutFields';
import TankCleaningFields from '@/components/TankCleaningFields';
import LeakRepairFields from '@/components/LeakRepairFields';
import FlushingFields from '@/components/FlushingFields';
import FuelActivityFields from '@/components/FuelActivityFields';
import ChlorineRefillFields from '@/components/ChlorineRefillFields';
import GensetMonitoringFields from '@/components/GensetMonitoringFields';
import { isFuelActivityType } from '@/lib/fuel-activities';

interface ActivityCategoryFieldsProps {
  activityType: string;
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  meterCalc: ReturnType<typeof computeMeterTestResult>;
  sigCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  sigDrawingRef: MutableRefObject<boolean>;
  setHasSignature: (v: boolean) => void;
  activityDate?: string;
  leadOpName?: string;
  performedBySummary?: string;
}

export default function ActivityCategoryFields({
  activityType,
  fields,
  setFields,
  meterCalc,
  sigCanvasRef,
  sigDrawingRef,
  setHasSignature,
  activityDate,
  leadOpName,
  performedBySummary,
}: ActivityCategoryFieldsProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  function getCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  return (
    <>
      {activityType === 'genset_monitoring' && (
        <GensetMonitoringFields fields={fields} setFields={setFields} />
      )}

      {activityType === 'pump_monitoring' && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--info-border)' }}>
          <strong style={{ fontSize: 12.5, color: 'var(--accent)' }}>Pump House Readings</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Pressure (PSI)
              <input className="input" type="number" step="0.1" value={fields.pressurePsi} onChange={(e) => patch({ pressurePsi: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Flow (LPS)
              <input className="input" type="number" step="0.1" value={fields.flowLps} onChange={(e) => patch({ flowLps: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Totalizer (m³)
              <input className="input" type="number" step="0.01" value={fields.totalizerReading} onChange={(e) => patch({ totalizerReading: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Chlorine Res. (mg/L)
              <input className="input" type="number" step="0.01" value={fields.chlorineResidual} onChange={(e) => patch({ chlorineResidual: e.target.value })} />
            </label>
          </div>
        </div>
      )}

      {activityType === 'flushing' && <FlushingFields fields={fields} setFields={setFields} />}

      {isFuelActivityType(activityType) && (
        <FuelActivityFields
          activityType={activityType}
          fields={fields}
          setFields={setFields}
          leadOpName={leadOpName}
        />
      )}

      {activityType === 'meter_test' && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--violet-border)' }}>
          <strong style={{ fontSize: 12.5, color: 'var(--violet-fg)' }}>Volumetric Meter Calibration Test</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account # (12-char auto-parse)
              <input className="input" value={fields.accountNumber} onChange={(e) => patch({ accountNumber: e.target.value })} placeholder="e.g. 001002003004" />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account Name
              <input className="input" value={fields.accountName} onChange={(e) => patch({ accountName: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Meter Brand
              <input className="input" value={fields.meterBrand} onChange={(e) => patch({ meterBrand: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Serial #
              <input className="input" value={fields.meterSerialNumber} onChange={(e) => patch({ meterSerialNumber: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Size
              <input className="input" value={fields.meterSize} onChange={(e) => patch({ meterSize: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Ref. Vol (m³)
              <input className="input" type="number" step="0.001" value={fields.refVolumeM3} onChange={(e) => patch({ refVolumeM3: e.target.value })} />
            </label>
          </div>
          <div className="grid-2" style={{ gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 2, fontSize: 11.5 }}>
              Initial
              <input className="input" type="number" step="0.0001" value={fields.initialReading} onChange={(e) => patch({ initialReading: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 2, fontSize: 11.5 }}>
              Trial 1
              <input className="input" type="number" step="0.0001" value={fields.reading1} onChange={(e) => patch({ reading1: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 2, fontSize: 11.5 }}>
              Trial 2
              <input className="input" type="number" step="0.0001" value={fields.reading2} onChange={(e) => patch({ reading2: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 2, fontSize: 11.5 }}>
              Trial 3
              <input className="input" type="number" step="0.0001" value={fields.reading3} onChange={(e) => patch({ reading3: e.target.value })} />
            </label>
          </div>
          {meterCalc.avgErr !== null && (
            <div
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                background: meterCalc.verdict === 'Passed' ? 'var(--ok-bg)' : 'var(--danger-bg)',
                color: meterCalc.verdict === 'Passed' ? 'var(--ok-fg)' : 'var(--danger-fg)',
                fontSize: 12.5,
                fontWeight: 700,
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span>Avg Error: {meterCalc.avgErr}% ({meterCalc.verdict})</span>
              <span>Recommendation: {meterCalc.recommendation}</span>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Witnessed By
              <input className="input" value={fields.witnessedBy} onChange={(e) => patch({ witnessedBy: e.target.value })} placeholder="Customer / rep name" />
            </label>
            <div style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Witness Signature</span>
                <button
                  type="button"
                  style={{ background: 'transparent', border: 'none', color: 'var(--accent)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', minHeight: 34, padding: '4px 8px' }}
                  onClick={() => {
                    const cv = sigCanvasRef.current;
                    if (cv) cv.getContext('2d')?.clearRect(0, 0, cv.width, cv.height);
                    setHasSignature(false);
                  }}
                >
                  Clear
                </button>
              </div>
              <canvas
                ref={sigCanvasRef}
                width={260}
                height={76}
                style={{
                  width: '100%',
                  height: 76,
                  background: '#ffffff',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  touchAction: 'none',
                }}
                onPointerDown={(e) => {
                  const cv = sigCanvasRef.current;
                  const ctx = cv?.getContext('2d');
                  if (!cv || !ctx) return;
                  sigDrawingRef.current = true;
                  const pt = getCanvasCoords(e);
                  ctx.strokeStyle = '#0f172a';
                  ctx.lineWidth = 2;
                  ctx.lineCap = 'round';
                  ctx.beginPath();
                  ctx.moveTo(pt.x, pt.y);
                  setHasSignature(true);
                }}
                onPointerMove={(e) => {
                  if (!sigDrawingRef.current) return;
                  const ctx = sigCanvasRef.current?.getContext('2d');
                  if (!ctx) return;
                  const pt = getCanvasCoords(e);
                  ctx.lineTo(pt.x, pt.y);
                  ctx.stroke();
                }}
                onPointerUp={() => {
                  sigDrawingRef.current = false;
                }}
                onPointerLeave={() => {
                  sigDrawingRef.current = false;
                }}
              />
            </div>
          </div>
        </div>
      )}

      {isMeterServiceActivity(activityType) && (
        <div
          className="card"
          style={{
            padding: 10,
            display: 'grid',
            gap: 8,
            borderColor: activityType === 'disconnection' ? 'var(--danger-border, var(--danger))' : 'var(--ok-border)',
          }}
        >
          <strong
            style={{
              fontSize: 12.5,
              color: activityType === 'disconnection' ? 'var(--danger)' : 'var(--ok-fg)',
            }}
          >
            {activityType === 'disconnection' ? 'Meter Disconnection Details' : 'Meter Reconnection Details'}
          </strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account # (12-char auto-parse)
              <input
                className="input"
                value={fields.accountNumber}
                onChange={(e) => patch({ accountNumber: e.target.value })}
                placeholder="e.g. 001002003004"
              />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account Name
              <input
                className="input"
                value={fields.accountName}
                onChange={(e) => patch({ accountName: e.target.value })}
              />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              {activityType === 'disconnection'
                ? 'Meter Reading Upon Disconnection (m³) *'
                : 'Current Meter Reading Upon Reconnection (m³) *'}
              <input
                className="input"
                type="number"
                step="0.01"
                min="0"
                required
                placeholder="e.g. 124.50"
                value={fields.currentMeterReading}
                onChange={(e) => patch({ currentMeterReading: e.target.value })}
              />
            </label>
          </div>
        </div>
      )}

      {isMeterFieldActivity(activityType) && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--ok-border)' }}>
          <strong style={{ fontSize: 12.5, color: 'var(--ok-fg)' }}>Customer &amp; Meter Details</strong>
          <div className="grid-2" style={{ gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account # (12-char auto-parse)
              <input className="input" value={fields.accountNumber} onChange={(e) => patch({ accountNumber: e.target.value })} placeholder="e.g. 001002003004" />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account Name
              <input className="input" value={fields.accountName} onChange={(e) => patch({ accountName: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Meter Running?
              <select className="input" value={fields.isMeterRunning} onChange={(e) => patch({ isMeterRunning: e.target.value as 'Yes' | 'No' })}>
                <option value="Yes">Yes</option>
                <option value="No">No</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Needs Declogging?
              <select className="input" value={fields.needsDeclogging} onChange={(e) => patch({ needsDeclogging: e.target.value as 'No' | 'Yes' })}>
                <option value="No">No</option>
                <option value="Yes">Yes</option>
              </select>
            </label>
          </div>
          <div className="grid-2" style={{ gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Old Brand / Serial
              <input className="input" value={fields.oldMeterSerial} onChange={(e) => patch({ oldMeterSerial: e.target.value })} placeholder="Serial #" />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Old Reading
              <input className="input" type="number" step="0.01" value={fields.oldMeterReading} onChange={(e) => patch({ oldMeterReading: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              New Brand / Serial
              <input className="input" value={fields.newMeterSerial} onChange={(e) => patch({ newMeterSerial: e.target.value })} placeholder="Serial #" />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              New Initial Read
              <input className="input" type="number" step="0.01" value={fields.newMeterReading} onChange={(e) => patch({ newMeterReading: e.target.value })} />
            </label>
          </div>
        </div>
      )}

      {(activityType === 'leak_repair' || activityType === 'leak_detection' || activityType === 'valve_replacement') && (
        <LeakRepairFields activityType={activityType} fields={fields} setFields={setFields} />
      )}

      {(activityType === 'low_pressure' || activityType === 'no_water_supply') && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--info-border)' }}>
          <strong style={{ fontSize: 12.5, color: 'var(--accent)' }}>
            {activityType === 'low_pressure' ? 'Low Pressure Inspection Details' : 'No Water Supply Investigation Details'}
          </strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account # (12-char auto-parse)
              <input className="input" value={fields.accountNumber} onChange={(e) => patch({ accountNumber: e.target.value })} placeholder="Optional 12-char account #" />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Account Name
              <input className="input" value={fields.accountName} onChange={(e) => patch({ accountName: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Observed Line Pressure (PSI)
              <input className="input" type="number" step="0.1" value={fields.pressurePsi} onChange={(e) => patch({ pressurePsi: e.target.value })} placeholder="e.g. 12.5" />
            </label>
          </div>
        </div>
      )}

      {activityType === 'tankering' && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--violet-border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 12.5, color: 'var(--violet-fg)' }}>Water Hauling / Tanker Log</strong>
            <button
              type="button"
              className="btn btn-add"
              style={{ minHeight: 30, padding: '3px 10px', fontSize: 12 }}
              onClick={() =>
                setFields((prev) => ({
                  ...prev,
                  haulingCycles: [
                    ...prev.haulingCycles,
                    { sourceLocation: '', deliveryLocation: '', volumeM3: '', loadingTime: '', injectionTime: '' },
                  ],
                }))
              }
            >
              + Trip Cycle
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
            <input className="input" placeholder="Vehicle Type" value={fields.vehicleType} onChange={(e) => patch({ vehicleType: e.target.value })} />
            <input className="input" placeholder="Plate #" value={fields.plateNumber} onChange={(e) => patch({ plateNumber: e.target.value })} />
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            Driver: <strong>{leadOpName || 'Auto-filled from Lead Operator above'}</strong>
          </div>
          {fields.haulingCycles.map((c, idx) => (
            <div key={idx} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <input
                className="input"
                aria-label={`Trip ${idx + 1} source location`}
                style={{ flex: '1 1 140px', minWidth: 0 }}
                placeholder="Source"
                value={c.sourceLocation}
                onChange={(e) =>
                  setFields((prev) => ({
                    ...prev,
                    haulingCycles: prev.haulingCycles.map((x, i) => (i === idx ? { ...x, sourceLocation: e.target.value } : x)),
                  }))
                }
              />
              <input
                className="input"
                aria-label={`Trip ${idx + 1} delivery location`}
                style={{ flex: '1 1 140px', minWidth: 0 }}
                placeholder="Delivery site"
                value={c.deliveryLocation}
                onChange={(e) =>
                  setFields((prev) => ({
                    ...prev,
                    haulingCycles: prev.haulingCycles.map((x, i) => (i === idx ? { ...x, deliveryLocation: e.target.value } : x)),
                  }))
                }
              />
              <input
                className="input"
                aria-label={`Trip ${idx + 1} volume in m³`}
                style={{ flex: '0 1 100px', minWidth: 80 }}
                type="number"
                step="0.1"
                placeholder="m³"
                value={c.volumeM3}
                onChange={(e) =>
                  setFields((prev) => ({
                    ...prev,
                    haulingCycles: prev.haulingCycles.map((x, i) => (i === idx ? { ...x, volumeM3: e.target.value } : x)),
                  }))
                }
              />
              {fields.haulingCycles.length > 1 && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-soft"
                  aria-label={`Remove trip cycle ${idx + 1}`}
                  onClick={() =>
                    setFields((prev) => ({
                      ...prev,
                      haulingCycles: prev.haulingCycles.filter((_, i) => i !== idx),
                    }))
                  }
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {activityType === 'chlorine_refill' && <ChlorineRefillFields fields={fields} setFields={setFields} />}

      {activityType === 'water_sampling' && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--teal)' }}>
          <strong style={{ fontSize: 12.5, color: 'var(--teal)' }}>Water Quality / Chlorination Readings</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Free Cl₂ (mg/L)
              <input className="input" type="number" step="0.01" value={fields.chlorineResidual} onChange={(e) => patch({ chlorineResidual: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Turbidity (NTU)
              <input className="input" type="number" step="0.01" value={fields.turbidityNtu} onChange={(e) => patch({ turbidityNtu: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              pH Level
              <input className="input" type="number" step="0.1" value={fields.phLevel} onChange={(e) => patch({ phLevel: e.target.value })} />
            </label>
          </div>
        </div>
      )}

      {activityType === 'backwash' && (() => {
        const bwVol = computeBackwashVolume({
          mode: fields.backwashVolumeMode,
          meterBefore: fields.backwashMeterBefore,
          meterAfter: fields.backwashMeterAfter,
          pipeDiameterMm: fields.backwashPipeDiameterMm,
          orificePressurePsi: fields.backwashOrificePressurePsi,
          dischargeCoeff: fields.backwashDischargeCoeff,
          containerLiters: fields.backwashContainerLiters,
          fillSeconds: fields.backwashFillSeconds,
          flowRate: fields.backwashFlowRate,
          flowUnit: fields.backwashFlowUnit,
          durationMin: fields.backwashDurationMin,
        });
        const mode = fields.backwashVolumeMode;
        const isEstimated = isEstimatedBackwashMode(mode);
        const meterInvalidOrder =
          mode === 'metered' &&
          bwVol.meterBefore !== null &&
          bwVol.meterAfter !== null &&
          bwVol.meterAfter <= bwVol.meterBefore;

        return (
          <div className="card" style={{ padding: 10, display: 'grid', gap: 10, borderColor: 'var(--violet-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 12.5, color: 'var(--violet-fg)' }}>MMF / Filter Backwash Telemetry</strong>
              {bwVol.volumeM3 !== null && (
                <span
                  style={{
                    background: isEstimated ? 'var(--warn-bg)' : 'var(--ok-bg)',
                    color: isEstimated ? 'var(--warn-fg)' : 'var(--ok-fg)',
                    padding: '2px 8px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                  }}
                >
                  {isEstimated ? 'Est. Water Used' : 'Water Used'}: {bwVol.volumeM3.toFixed(2)} m³
                </span>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Duration (mins, auto from time)
                <input
                  className="input"
                  type="text"
                  inputMode="numeric"
                  value={fields.backwashDurationMin}
                  readOnly
                  aria-readonly="true"
                  tabIndex={-1}
                  placeholder="Auto from start & end time"
                  style={{ background: 'var(--surface-muted)', color: 'var(--text-secondary)', cursor: 'not-allowed' }}
                />
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Pressure In — Before Backwash (PSI) *
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  placeholder="e.g. 35"
                  value={fields.backwashPressureInPsi}
                  onChange={(e) => patch({ backwashPressureInPsi: e.target.value })}
                />
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Pressure Out — Before Backwash (PSI) *
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  placeholder="e.g. 22"
                  value={fields.backwashPressureOutPsi}
                  onChange={(e) => patch({ backwashPressureOutPsi: e.target.value })}
                />
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Discharge Clarity
                <select
                  className="input"
                  value={fields.waterClarity}
                  onChange={(e) => patch({ waterClarity: e.target.value as ActivityDetailFieldsState['waterClarity'] })}
                >
                  <option value="Clear">Clear</option>
                  <option value="Slightly Turbid">Slightly Turbid</option>
                  <option value="Turbid">Turbid</option>
                </select>
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Product Turbidity — Start (NTU) *
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="e.g. 1.25"
                  value={fields.productTurbidityStartNtu}
                  onChange={(e) => patch({ productTurbidityStartNtu: e.target.value })}
                />
              </label>
              <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                Product Turbidity — End (NTU) *
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="e.g. 0.45"
                  value={fields.productTurbidityEndNtu}
                  onChange={(e) => patch({ productTurbidityEndNtu: e.target.value })}
                />
              </label>
            </div>

            <div
              style={{
                padding: 8,
                borderRadius: 8,
                border: '1px solid var(--border-light)',
                background: 'var(--surface-muted)',
                display: 'grid',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                Backwash Water Volume
              </span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {BACKWASH_VOLUME_MODE_OPTIONS.map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => patch({ backwashVolumeMode: opt.id as BackwashVolumeMode })}
                      style={{
                        fontSize: 11.5,
                        fontWeight: 700,
                        background: active
                          ? opt.id === 'metered'
                            ? 'var(--ok-bg)'
                            : 'var(--warn-bg)'
                          : 'var(--surface)',
                        color: active
                          ? opt.id === 'metered'
                            ? 'var(--ok-fg)'
                            : 'var(--warn-fg)'
                          : 'var(--text)',
                        borderColor: active
                          ? opt.id === 'metered'
                            ? 'var(--ok-border)'
                            : 'var(--warn-border)'
                          : 'var(--border)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {mode === 'metered' && (
                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Meter Reading — Before Backwash (m³) *
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        placeholder="e.g. 1050.20"
                        value={fields.backwashMeterBefore}
                        onChange={(e) => patch({ backwashMeterBefore: e.target.value })}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Meter Reading — After Backwash (m³) *
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        placeholder="e.g. 1068.70"
                        value={fields.backwashMeterAfter}
                        onChange={(e) => patch({ backwashMeterAfter: e.target.value })}
                      />
                    </label>
                  </div>
                  {meterInvalidOrder ? (
                    <span style={{ fontSize: 11.5, color: 'var(--danger)', fontWeight: 600 }}>
                      After reading must be greater than Before reading.
                    </span>
                  ) : bwVol.formulaText ? (
                    <span style={{ fontSize: 11.5, color: 'var(--ok-fg)', fontWeight: 600 }}>
                      Volume Used: {bwVol.formulaText}
                    </span>
                  ) : null}
                </div>
              )}

              {mode === 'orifice' && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>Quick Pipe Size:</span>
                      {BACKWASH_PIPE_BORE_PRESETS_MM.map((preset) => {
                        const selected = fields.backwashPipeDiameterMm === preset.mm;
                        return (
                          <button
                            key={preset.mm}
                            type="button"
                            className="btn btn-xs"
                            onClick={() => patch({ backwashPipeDiameterMm: preset.mm })}
                            style={{
                              fontSize: 11,
                              background: selected ? 'var(--accent)' : 'var(--surface)',
                              color: selected ? '#ffffff' : 'var(--text)',
                              borderColor: selected ? 'var(--accent)' : 'var(--border)',
                            }}
                          >
                            {preset.label} ({preset.mm}mm)
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Backwash Pipe / Drain Diameter (mm) *
                      <input
                        className="input"
                        type="number"
                        step="0.1"
                        min="0.1"
                        required
                        placeholder="e.g. 50"
                        value={fields.backwashPipeDiameterMm}
                        onChange={(e) => patch({ backwashPipeDiameterMm: e.target.value })}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Pressure During Backwash (PSI) *
                      <input
                        className="input"
                        type="number"
                        step="0.1"
                        min="0.1"
                        required
                        placeholder="e.g. 15"
                        value={fields.backwashOrificePressurePsi}
                        onChange={(e) => patch({ backwashOrificePressurePsi: e.target.value })}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Discharge Coefficient (μ)
                      <select
                        className="input"
                        value={fields.backwashDischargeCoeff}
                        onChange={(e) => patch({ backwashDischargeCoeff: e.target.value })}
                      >
                        {BACKWASH_DISCHARGE_COEFF_PRESETS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <span style={{ fontSize: 11.5, color: bwVol.formulaText ? 'var(--warn-fg)' : 'var(--text-muted)', fontWeight: bwVol.formulaText ? 600 : 400 }}>
                    {bwVol.formulaText
                      ? `Est. Volume Used (Q = μ·A·√(2ΔP/ρ) × t): ${bwVol.formulaText}`
                      : 'Uses the same Torricelli orifice calculation as Line Flushing with auto-calculated Backwash Duration.'}
                  </span>
                  {bwVol.orifice?.highPressureDropWarning && (
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      Note: Measure pressure at the backwash drain/outlet side when possible — filter media headloss lowers discharge flow compared to raw inlet PSI.
                    </span>
                  )}
                </div>
              )}

              {mode === 'bucket_test' && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>Container Preset:</span>
                    {BACKWASH_CONTAINER_PRESETS_L.map((preset) => {
                      const selected = fields.backwashContainerLiters === preset.liters;
                      return (
                        <button
                          key={preset.liters}
                          type="button"
                          className="btn btn-xs"
                          onClick={() => patch({ backwashContainerLiters: preset.liters })}
                          style={{
                            fontSize: 11,
                            background: selected ? 'var(--accent)' : 'var(--surface)',
                            color: selected ? '#ffffff' : 'var(--text)',
                            borderColor: selected ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Test Container Volume (Liters) *
                      <input
                        className="input"
                        type="number"
                        step="0.1"
                        min="0.1"
                        required
                        placeholder="e.g. 20"
                        value={fields.backwashContainerLiters}
                        onChange={(e) => patch({ backwashContainerLiters: e.target.value })}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Time to Fill Container (seconds) *
                      <input
                        className="input"
                        type="number"
                        step="0.1"
                        min="0.1"
                        required
                        placeholder="e.g. 12"
                        value={fields.backwashFillSeconds}
                        onChange={(e) => patch({ backwashFillSeconds: e.target.value })}
                      />
                    </label>
                  </div>
                  <span style={{ fontSize: 11.5, color: bwVol.formulaText ? 'var(--warn-fg)' : 'var(--text-muted)', fontWeight: bwVol.formulaText ? 600 : 400 }}>
                    {bwVol.formulaText
                      ? `Est. Volume Used: ${bwVol.formulaText}`
                      : 'Time how many seconds it takes to fill a known pail/drum at the waste line; multiplied automatically by Backwash Duration.'}
                  </span>
                </div>
              )}

              {mode === 'flow_rate' && (
                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 150px', gap: 8, alignItems: 'end' }}>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Backwash Flow Rate *
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        placeholder="e.g. 5"
                        value={fields.backwashFlowRate}
                        onChange={(e) => patch({ backwashFlowRate: e.target.value })}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
                      Flow Unit
                      <select
                        className="input"
                        value={fields.backwashFlowUnit}
                        onChange={(e) => patch({ backwashFlowUnit: e.target.value as BackwashFlowUnit })}
                      >
                        {BACKWASH_FLOW_UNIT_OPTIONS.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <span style={{ fontSize: 11.5, color: bwVol.formulaText ? 'var(--warn-fg)' : 'var(--text-muted)', fontWeight: bwVol.formulaText ? 600 : 400 }}>
                    {bwVol.formulaText
                      ? `Est. Volume Used: ${bwVol.formulaText}`
                      : 'Auto-calculated from Flow Rate × Backwash Duration (mins).'}
                  </span>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {activityType === 'thermal_scanning' && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--warn-border)' }}>
          <strong style={{ fontSize: 12.5, color: 'var(--warn-fg)' }}>Thermal Scanning Readings</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Max Temp (°C)
              <input className="input" type="number" step="0.1" value={fields.maxTempC} onChange={(e) => patch({ maxTempC: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Hotspot Detected?
              <select className="input" value={fields.hotspotFound} onChange={(e) => patch({ hotspotFound: e.target.value as 'No' | 'Yes' })}>
                <option value="No">No (Normal)</option>
                <option value="Yes">Yes (Needs Attention)</option>
              </select>
            </label>
          </div>
        </div>
      )}

      {activityType === 'water_level_monitoring' && (
        <div className="card" style={{ padding: 10, display: 'grid', gap: 8, borderColor: 'var(--warn-border)' }}>
          <strong style={{ fontSize: 12.5, color: 'var(--warn-fg)' }}>Well Water Level (SWL &amp; PWL)</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Static Water Level — SWL (m)
              <input className="input" type="number" step="0.01" value={fields.swlMeters} onChange={(e) => patch({ swlMeters: e.target.value })} />
            </label>
            <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
              Pumping Water Level — PWL (m)
              <input className="input" type="number" step="0.01" value={fields.pwlMeters} onChange={(e) => patch({ pwlMeters: e.target.value })} />
            </label>
          </div>
        </div>
      )}

      {activityType === 'well_pull_out' && (
        <WellPulloutFields
          value={fields.wellPullout}
          onChange={(wellPullout) => patch({ wellPullout })}
          activityDate={activityDate}
          performedBySummary={performedBySummary}
        />
      )}

      {activityType === 'tank_cleaning' && (
        <TankCleaningFields
          value={fields.tankCleaning}
          onChange={(tankCleaning) => patch({ tankCleaning })}
          activityDate={activityDate}
          leadOpName={leadOpName ?? performedBySummary}
        />
      )}
    </>
  );
}
