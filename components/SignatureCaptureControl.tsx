'use client';

import { useRef, useState } from 'react';
import {
  isValidSignatureDataUrl,
  processUploadedSignatureImage,
  trimAndExportCanvasSignature,
} from '@/lib/signature-utils';
import { AlertBanner, SegmentedTabs } from '@/components/ui';

export interface SignatureCaptureControlProps {
  value: string | null;
  onChange: (nextSignature: string | null) => void;
  disabled?: boolean;
}

/**
 * Dual-mode signature capture (Draw on Canvas or Upload PNG/JPG/WebP with white-background cleanup).
 */
export default function SignatureCaptureControl({
  value,
  onChange,
  disabled = false,
}: SignatureCaptureControlProps) {
  const [mode, setMode] = useState<'draw' | 'upload'>('draw');
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [err, setErr] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  function getCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const cv = canvasRef.current;
    if (!cv) return { x: 0, y: 0 };
    const rect = cv.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (cv.width / Math.max(1, rect.width)),
      y: (e.clientY - rect.top) * (cv.height / Math.max(1, rect.height)),
    };
  }

  function clearCanvas() {
    const cv = canvasRef.current;
    if (cv) {
      cv.getContext('2d')?.clearRect(0, 0, cv.width, cv.height);
    }
    onChange(null);
    setErr('');
  }

  function finishStroke() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const cv = canvasRef.current;
    if (!cv) return;
    const exported = trimAndExportCanvasSignature(cv);
    onChange(exported);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr('');
    setProcessing(true);
    try {
      const processed = await processUploadedSignatureImage(file, {
        removeWhiteBackground: removeWhiteBg,
      });
      onChange(processed);
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : 'Failed to process uploaded signature image.');
    } finally {
      setProcessing(false);
    }
  }

  const hasValidPreview = isValidSignatureDataUrl(value);

  return (
    <div className="stack-sm">
      <div className="row-between-wrap">
        <SegmentedTabs<'draw' | 'upload'>
          ariaLabel="Signature capture method"
          value={mode}
          onChange={setMode}
          items={[
            { id: 'draw', label: 'Draw Signature' },
            { id: 'upload', label: 'Upload Image' },
          ]}
        />
        {hasValidPreview && (
          <button
            type="button"
            className="btn btn-xs btn-danger-soft"
            disabled={disabled || processing}
            onClick={clearCanvas}
          >
            Clear Signature
          </button>
        )}
      </div>

      {err && <AlertBanner tone="danger">{err}</AlertBanner>}

      {mode === 'draw' ? (
        <div className="stack-xs">
          <div
            style={{
              background: '#ffffff',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 6,
            }}
          >
            <canvas
              ref={canvasRef}
              width={440}
              height={130}
              aria-label="Signature drawing pad"
              style={{
                width: '100%',
                height: 120,
                touchAction: 'none',
                display: 'block',
                cursor: disabled ? 'not-allowed' : 'crosshair',
              }}
              onPointerDown={(e) => {
                if (disabled) return;
                const cv = canvasRef.current;
                const ctx = cv?.getContext('2d');
                if (!cv || !ctx) return;
                cv.setPointerCapture?.(e.pointerId);
                drawingRef.current = true;
                const pt = getCanvasCoords(e);
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 2.4;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.beginPath();
                ctx.moveTo(pt.x, pt.y);
                ctx.lineTo(pt.x + 0.01, pt.y + 0.01);
                ctx.stroke();
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current || disabled) return;
                const ctx = canvasRef.current?.getContext('2d');
                if (!ctx) return;
                const pt = getCanvasCoords(e);
                ctx.lineTo(pt.x, pt.y);
                ctx.stroke();
              }}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
            />
          </div>
          <div className="row-between-wrap">
            <span className="text-secondary-xs">Sign above with finger, stylus, or mouse.</span>
            <button type="button" className="btn-link text-xs" disabled={disabled} onClick={clearCanvas}>
              Reset Pad
            </button>
          </div>
        </div>
      ) : (
        <div className="field-subpanel stack-xs">
          <label className="row-xs text-xs font-bold" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={removeWhiteBg}
              disabled={disabled || processing}
              onChange={(e) => setRemoveWhiteBg(e.target.checked)}
            />
            <span>Remove white paper background (recommended for scanned signatures)</span>
          </label>
          <div className="row-wrap" style={{ gap: 8, alignItems: 'center' }}>
            <label
              className="btn btn-sm"
              style={{ cursor: disabled || processing ? 'not-allowed' : 'pointer' }}
            >
              {processing ? 'Processing…' : 'Choose PNG / JPG / WebP'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                disabled={disabled || processing}
                onChange={(e) => void handleFileSelect(e)}
              />
            </label>
            <span className="text-secondary-xs">Auto-resized cleanly for report headers &amp; printouts.</span>
          </div>
        </div>
      )}

      {hasValidPreview && (
        <div className="stack-xs">
          <span className="text-secondary-xs font-bold">Signature Preview on White Paper</span>
          <div
            style={{
              background: '#ffffff',
              border: '1px dashed var(--border)',
              borderRadius: 6,
              padding: '8px 12px',
              display: 'grid',
              placeItems: 'center',
              minHeight: 56,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value}
              alt="Signature preview"
              style={{ maxHeight: 48, maxWidth: '100%', objectFit: 'contain' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
