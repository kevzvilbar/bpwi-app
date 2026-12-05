'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { startHighAccuracyGpsCapture } from '@/lib/gps-accuracy';
import { parseLatLngPair, type RouteStop } from '@/lib/route-footprints';
import { AlertBanner } from '@/components/ui';

const GpsPinPickerModal = dynamic(() => import('@/components/GpsPinPickerModal'), { ssr: false });

const MUTED_BOX_STYLE = {
  borderRadius: 8,
  background: 'var(--surface-muted)',
  border: '1px solid var(--border)',
};

export interface RouteLegacyHqEditorProps {
  open: boolean;
  isAdmin?: boolean;
  routeBasesTableReady?: boolean;
  baseHqLabel: string;
  setBaseHqLabel: (val: string) => void;
  baseHqLatStr: string;
  setBaseHqLatStr: (val: string) => void;
  baseHqLngStr: string;
  setBaseHqLngStr: (val: string) => void;
  parsedHqCoords: { lat: number; lng: number } | null;
  stops: RouteStop[];
  onApplyHqCoords: (latStr: string, lngStr: string, statusText: string) => void;
  onClearHq: () => void;
}

/**
 * Browser-local Base HQ coordinate editor + GPS / map pin picker fallback used when
 * `route_bases` migration 044 is not yet enabled.
 */
export default function RouteLegacyHqEditor({
  open,
  isAdmin,
  routeBasesTableReady,
  baseHqLabel,
  setBaseHqLabel,
  baseHqLatStr,
  setBaseHqLatStr,
  baseHqLngStr,
  setBaseHqLngStr,
  parsedHqCoords,
  stops,
  onApplyHqCoords,
  onClearHq,
}: RouteLegacyHqEditorProps) {
  const [hqStatusMsg, setHqStatusMsg] = useState('');
  const [capturingHqGps, setCapturingHqGps] = useState(false);
  const [hqPinModalOpen, setHqPinModalOpen] = useState(false);
  const [hqHintCoords, setHqHintCoords] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const cancelHqGpsRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    cancelHqGpsRef.current?.();
    cancelHqGpsRef.current = null;
  }, []);

  const captureCurrentHqGps = () => {
    if (capturingHqGps) {
      cancelHqGpsRef.current?.();
      cancelHqGpsRef.current = null;
      setCapturingHqGps(false);
      setHqStatusMsg('Cancelled GPS capture.');
      return;
    }
    setCapturingHqGps(true);
    setHqStatusMsg('Locking high-accuracy GPS (target ≤3m, max 10m)…');
    cancelHqGpsRef.current = startHighAccuracyGpsCapture({
      onProgress: (prog) => {
        setHqHintCoords({ ...prog.lastCoords, accuracy: prog.bestAccuracy });
        setHqStatusMsg(
          prog.validCount > 0
            ? `Refining Base HQ… ±${prog.currentAccuracy}m (${prog.validCount}/${prog.targetSamples} tight fixes)`
            : `Locking Base HQ… ±${prog.currentAccuracy}m (waiting for ≤10m · ${prog.elapsedSec}s)`,
        );
      },
      onLocked: (res) => {
        cancelHqGpsRef.current = null;
        setCapturingHqGps(false);
        const latStr = res.lat.toFixed(6);
        const lngStr = res.lng.toFixed(6);
        setHqHintCoords({ lat: res.lat, lng: res.lng, accuracy: res.accuracy });
        onApplyHqCoords(latStr, lngStr, `✓ Captured Base HQ (${latStr}, ${lngStr} · GPS ±${res.accuracy}m)`);
      },
      onError: (failure) => {
        cancelHqGpsRef.current = null;
        setCapturingHqGps(false);
        if (failure.lastCoords) setHqHintCoords({ ...failure.lastCoords, accuracy: failure.bestAccuracy });
        setHqStatusMsg(failure.message);
      },
    });
  };

  const copyHqFromFirstStop = () => {
    const firstActStop = stops.find((s) => s.kind === 'activity');
    if (!firstActStop) return;
    const statusText = `✓ Set Base HQ from Stop #${firstActStop.sequence}`;
    setHqStatusMsg(statusText);
    onApplyHqCoords(firstActStop.lat.toFixed(6), firstActStop.lng.toFixed(6), statusText);
  };

  const hqInputs = [
    { label: 'HQ Label', value: baseHqLabel, onChange: setBaseHqLabel, placeholder: 'Main Plant / Base HQ', decimal: false },
    { label: 'Latitude', value: baseHqLatStr, onChange: setBaseHqLatStr, placeholder: 'e.g. 10.775100', decimal: true },
    { label: 'Longitude', value: baseHqLngStr, onChange: setBaseHqLngStr, placeholder: 'e.g. 122.543200', decimal: true },
  ];

  return (
    <>
      {open && (
        <div className="card-pad-sm stack-sm" style={MUTED_BOX_STYLE}>
          {routeBasesTableReady === false && (
            <AlertBanner tone="warn">
              Run migration <code>044_route_bases.sql</code> in Supabase to enable shared multi-base employee groups. Using browser-local Base HQ fallback for now.
            </AlertBanner>
          )}
          <div className="text-sm font-bold">Plant / Base HQ Coordinates (saved in this browser)</div>
          <div className="row-wrap" style={{ alignItems: 'end' }}>
            {hqInputs.map((f) => (
              <label key={f.label} className="field-label" style={{ flex: '1 1 140px', minWidth: 0 }}>
                <span>{f.label}</span>
                <input
                  className="input"
                  type="text"
                  inputMode={f.decimal ? 'decimal' : undefined}
                  value={f.value}
                  onChange={(e) => f.onChange(e.target.value)}
                  placeholder={f.placeholder}
                />
              </label>
            ))}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                if (!parseLatLngPair(baseHqLatStr, baseHqLngStr)) {
                  setHqStatusMsg('Enter valid numeric latitude (-90 to 90) and longitude (-180 to 180).');
                  return;
                }
                const msg = '✓ Base HQ saved and round-trip enabled.';
                setHqStatusMsg(msg);
                onApplyHqCoords(baseHqLatStr, baseHqLngStr, msg);
              }}
            >
              Save &amp; Enable
            </button>
            <button type="button" className="btn btn-sm" onClick={captureCurrentHqGps}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              {capturingHqGps ? 'Locking ≤10m… (Cancel)' : 'Use Device GPS (≤10m)'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                cancelHqGpsRef.current?.();
                cancelHqGpsRef.current = null;
                setCapturingHqGps(false);
                setHqPinModalOpen(true);
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
                <line x1="8" y1="2" x2="8" y2="18" />
                <line x1="16" y1="6" x2="16" y2="22" />
              </svg>
              Pin HQ on Map
            </button>
            {stops.some((s) => s.kind === 'activity') && (
              <button type="button" className="btn btn-sm" onClick={copyHqFromFirstStop}>
                Use Stop #1 GPS
              </button>
            )}
            {parsedHqCoords && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  onClearHq();
                  setHqStatusMsg('Cleared saved Base HQ.');
                }}
              >
                Clear
              </button>
            )}
          </div>
          {hqStatusMsg && <div className="text-secondary-sm">{hqStatusMsg}</div>}
        </div>
      )}

      {hqPinModalOpen && (
        <GpsPinPickerModal
          open={hqPinModalOpen}
          isAdmin={isAdmin}
          initialLat={parsedHqCoords?.lat ?? null}
          initialLng={parsedHqCoords?.lng ?? null}
          hintCoords={hqHintCoords}
          title="Pin Base HQ Location"
          onClose={() => setHqPinModalOpen(false)}
          onConfirm={({ lat, lng }) => {
            const latStr = lat.toFixed(6);
            const lngStr = lng.toFixed(6);
            const msg = `✓ Pinned Base HQ (${latStr}, ${lngStr})`;
            setHqPinModalOpen(false);
            setHqStatusMsg(msg);
            onApplyHqCoords(latStr, lngStr, msg);
          }}
        />
      )}
    </>
  );
}
