'use client';

import type { MutableRefObject } from 'react';
import type { computeMeterTestResult } from '@/lib/activity-types';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { FieldSection, FormField } from '@/components/ui';

interface MeteringFieldSetProps {
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
}

export function MeterTestFields({
  fields,
  setFields,
  meterCalc,
  sigCanvasRef,
  sigDrawingRef,
  setHasSignature,
}: MeteringFieldSetProps & {
  meterCalc: ReturnType<typeof computeMeterTestResult>;
  sigCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  sigDrawingRef: MutableRefObject<boolean>;
  setHasSignature: (v: boolean) => void;
}) {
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
    <FieldSection title="Volumetric Meter Calibration Test" tone="violet">
      <div className="form-grid-sm">
        <FormField label="Account # (12-char auto-parse)">
          <input className="input" value={fields.accountNumber} onChange={(e) => patch({ accountNumber: e.target.value })} placeholder="e.g. 001002003004" />
        </FormField>
        <FormField label="Account Name">
          <input className="input" value={fields.accountName} onChange={(e) => patch({ accountName: e.target.value })} />
        </FormField>
        <FormField label="Meter Brand">
          <input className="input" value={fields.meterBrand} onChange={(e) => patch({ meterBrand: e.target.value })} />
        </FormField>
        <FormField label="Serial #">
          <input className="input" value={fields.meterSerialNumber} onChange={(e) => patch({ meterSerialNumber: e.target.value })} />
        </FormField>
        <FormField label="Size">
          <input className="input" value={fields.meterSize} onChange={(e) => patch({ meterSize: e.target.value })} />
        </FormField>
        <FormField label="Ref. Vol (m³)">
          <input className="input" type="number" step="0.001" value={fields.refVolumeM3} onChange={(e) => patch({ refVolumeM3: e.target.value })} />
        </FormField>
      </div>
      <div className="grid-2" style={{ alignItems: 'end' }}>
        <FormField label="Initial">
          <input className="input" type="number" step="0.0001" value={fields.initialReading} onChange={(e) => patch({ initialReading: e.target.value })} />
        </FormField>
        <FormField label="Trial 1">
          <input className="input" type="number" step="0.0001" value={fields.reading1} onChange={(e) => patch({ reading1: e.target.value })} />
        </FormField>
        <FormField label="Trial 2">
          <input className="input" type="number" step="0.0001" value={fields.reading2} onChange={(e) => patch({ reading2: e.target.value })} />
        </FormField>
        <FormField label="Trial 3">
          <input className="input" type="number" step="0.0001" value={fields.reading3} onChange={(e) => patch({ reading3: e.target.value })} />
        </FormField>
      </div>
      {meterCalc.avgErr !== null && (
        <div className={`verdict-banner ${meterCalc.verdict === 'Passed' ? 'is-ok' : 'is-danger'}`}>
          <span>Avg Error: {meterCalc.avgErr}% ({meterCalc.verdict})</span>
          <span>Recommendation: {meterCalc.recommendation}</span>
        </div>
      )}
      <div className="grid-auto-md">
        <FormField label="Witnessed By">
          <input className="input" value={fields.witnessedBy} onChange={(e) => patch({ witnessedBy: e.target.value })} placeholder="Customer / rep name" />
        </FormField>
        <div className="stack-xs">
          <div className="row-between">
            <span className="field-label">Witness Signature</span>
            <button
              type="button"
              className="btn-link"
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
            className="sig-canvas"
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
    </FieldSection>
  );
}

export function MeterServiceFields({
  activityType,
  fields,
  setFields,
}: MeteringFieldSetProps & { activityType: string }) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));
  const isDisc = activityType === 'disconnection';

  return (
    <FieldSection
      title={isDisc ? 'Meter Disconnection Details' : 'Meter Reconnection Details'}
      tone={isDisc ? 'danger' : 'ok'}
    >
      <div className="form-grid-md">
        <FormField label="Account # (12-char auto-parse)">
          <input
            className="input"
            value={fields.accountNumber}
            onChange={(e) => patch({ accountNumber: e.target.value })}
            placeholder="e.g. 001002003004"
          />
        </FormField>
        <FormField label="Account Name">
          <input
            className="input"
            value={fields.accountName}
            onChange={(e) => patch({ accountName: e.target.value })}
          />
        </FormField>
        <FormField
          label={
            isDisc
              ? 'Meter Reading Upon Disconnection (m³) *'
              : 'Current Meter Reading Upon Reconnection (m³) *'
          }
        >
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
        </FormField>
      </div>
    </FieldSection>
  );
}

export function MeterFieldActivityFields({ fields, setFields }: MeteringFieldSetProps) {
  const patch = (updates: Partial<ActivityDetailFieldsState>) =>
    setFields((prev) => ({ ...prev, ...updates }));

  return (
    <FieldSection title="Customer & Meter Details" tone="ok">
      <div className="grid-2" style={{ alignItems: 'end' }}>
        <FormField label="Account # (12-char auto-parse)">
          <input className="input" value={fields.accountNumber} onChange={(e) => patch({ accountNumber: e.target.value })} placeholder="e.g. 001002003004" />
        </FormField>
        <FormField label="Account Name">
          <input className="input" value={fields.accountName} onChange={(e) => patch({ accountName: e.target.value })} />
        </FormField>
        <FormField label="Meter Running?">
          <select className="input" value={fields.isMeterRunning} onChange={(e) => patch({ isMeterRunning: e.target.value as 'Yes' | 'No' })}>
            <option value="Yes">Yes</option>
            <option value="No">No</option>
          </select>
        </FormField>
        <FormField label="Needs Declogging?">
          <select className="input" value={fields.needsDeclogging} onChange={(e) => patch({ needsDeclogging: e.target.value as 'No' | 'Yes' })}>
            <option value="No">No</option>
            <option value="Yes">Yes</option>
          </select>
        </FormField>
      </div>
      <div className="grid-2" style={{ alignItems: 'end' }}>
        <FormField label="Old Brand / Serial">
          <input className="input" value={fields.oldMeterSerial} onChange={(e) => patch({ oldMeterSerial: e.target.value })} placeholder="Serial #" />
        </FormField>
        <FormField label="Old Reading">
          <input className="input" type="number" step="0.01" value={fields.oldMeterReading} onChange={(e) => patch({ oldMeterReading: e.target.value })} />
        </FormField>
        <FormField label="New Brand / Serial">
          <input className="input" value={fields.newMeterSerial} onChange={(e) => patch({ newMeterSerial: e.target.value })} placeholder="Serial #" />
        </FormField>
        <FormField label="New Initial Read">
          <input className="input" type="number" step="0.01" value={fields.newMeterReading} onChange={(e) => patch({ newMeterReading: e.target.value })} />
        </FormField>
      </div>
    </FieldSection>
  );
}
