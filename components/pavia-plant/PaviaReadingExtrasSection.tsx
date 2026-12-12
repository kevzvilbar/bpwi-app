'use client';

import type { ChangeEvent } from 'react';
import type { PumpDutyMode } from '@/lib/pavia-plant-ops';
import { Badge, FormField } from '@/components/ui';

export interface MeterPhotoEntry {
  url: string;
  storagePath: string | null;
  preview: string;
}

export const MAX_METER_PHOTOS = 4;

export interface PaviaDesludgingSummaryLite {
  floc1Runs: number;
  floc2Runs: number;
  floc3Runs: number;
  clarifier1Runs: number;
  clarifier2Runs: number;
  source: 'activities' | 'legacy' | 'none';
}

export interface PaviaReadingExtrasSectionProps {
  readingDate: string;
  snapshotOpen: boolean;
  onToggleSnapshot: () => void;
  tank1: string;
  setTank1: (v: string) => void;
  tank2: string;
  setTank2: (v: string) => void;
  tank3: string;
  setTank3: (v: string) => void;
  tank4: string;
  setTank4: (v: string) => void;
  preMmfPump: PumpDutyMode;
  setPreMmfPump: (v: PumpDutyMode) => void;
  distPump: PumpDutyMode;
  setDistPump: (v: PumpDutyMode) => void;
  dayDesludging: PaviaDesludgingSummaryLite;
  photos: readonly MeterPhotoEntry[];
  uploadingPhoto: boolean;
  onPhotoUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemovePhoto: (idx: number) => void;
}

export default function PaviaReadingExtrasSection({
  readingDate,
  snapshotOpen,
  onToggleSnapshot,
  tank1,
  setTank1,
  tank2,
  setTank2,
  tank3,
  setTank3,
  tank4,
  setTank4,
  preMmfPump,
  setPreMmfPump,
  distPump,
  setDistPump,
  dayDesludging,
  photos,
  uploadingPhoto,
  onPhotoUpload,
  onRemovePhoto,
}: PaviaReadingExtrasSectionProps) {
  return (
    <>
      {/* Collapsible Plant Snapshot: Tanks 1-4, Boosters Main/Spare, Clarifier Desludging */}
      <div className="field-subpanel stack-xs">
        <div className="row-between">
          <strong style={{ fontSize: 12.5 }}>Optional Plant Snapshot (Tanks 1–4, Boosters &amp; Clarifiers)</strong>
          <button type="button" className="btn-link text-xs" onClick={onToggleSnapshot}>
            {snapshotOpen ? 'Hide' : 'Expand'}
          </button>
        </div>
        {snapshotOpen && (
          <div className="stack-xs" style={{ paddingTop: 4 }}>
            <div className="form-grid-sm">
              <FormField label="Product Tank 1 (%)">
                <input type="number" min="0" max="100" step="any" className="input" value={tank1} onChange={(e) => setTank1(e.target.value)} placeholder="0–100" />
              </FormField>
              <FormField label="Product Tank 2 (%)">
                <input type="number" min="0" max="100" step="any" className="input" value={tank2} onChange={(e) => setTank2(e.target.value)} placeholder="0–100" />
              </FormField>
              <FormField label="Product Tank 3 (%)">
                <input type="number" min="0" max="100" step="any" className="input" value={tank3} onChange={(e) => setTank3(e.target.value)} placeholder="0–100" />
              </FormField>
              <FormField label="Product Tank 4 (%)">
                <input type="number" min="0" max="100" step="any" className="input" value={tank4} onChange={(e) => setTank4(e.target.value)} placeholder="0–100" />
              </FormField>
            </div>
            <div className="form-grid-sm">
              <FormField label="Pre-MMF Booster Running">
                <select className="input" value={preMmfPump ?? ''} onChange={(e) => setPreMmfPump((e.target.value || null) as PumpDutyMode)}>
                  <option value="">Not recorded</option>
                  <option value="main">Main Booster</option>
                  <option value="spare">Spare Booster</option>
                  <option value="both">Both Running</option>
                </select>
              </FormField>
              <FormField label="Distribution Booster Running">
                <select className="input" value={distPump ?? ''} onChange={(e) => setDistPump((e.target.value || null) as PumpDutyMode)}>
                  <option value="">Not recorded</option>
                  <option value="main">Main Booster</option>
                  <option value="spare">Spare Booster</option>
                  <option value="both">Both Running</option>
                </select>
              </FormField>
            </div>
            <div
              className="text-secondary-xs"
              style={{
                padding: '8px 10px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              <span>
                <strong>Desludging ({readingDate}):</strong>{' '}
                Floc 1–3: {dayDesludging.floc1Runs}× / {dayDesludging.floc2Runs}× / {dayDesludging.floc3Runs}× ·{' '}
                Clarifier 1–2: {dayDesludging.clarifier1Runs}× / {dayDesludging.clarifier2Runs}×
              </span>
              <Badge
                tone={dayDesludging.source === 'activities' ? 'ok' : dayDesludging.source === 'legacy' ? 'info' : 'neutral'}
                size="sm"
              >
                {dayDesludging.source === 'activities'
                  ? 'Synced from Desludging logs'
                  : dayDesludging.source === 'legacy'
                    ? 'Historical snapshot'
                    : 'Log via + Desludging'}
              </Badge>
            </div>
          </div>
        )}
      </div>

      {/* Optional Meter Proof Photos */}
      <div className="field-subpanel stack-xs">
        <div className="row-between-wrap">
          <strong style={{ fontSize: 12.5 }}>Meter Photo Proof (optional · up to {MAX_METER_PHOTOS})</strong>
          <label className="btn btn-sm" style={{ cursor: photos.length >= MAX_METER_PHOTOS ? 'not-allowed' : 'pointer' }}>
            {uploadingPhoto ? 'Uploading…' : '+ Attach Photo'}
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              disabled={uploadingPhoto || photos.length >= MAX_METER_PHOTOS}
              onChange={onPhotoUpload}
            />
          </label>
        </div>
        {photos.length > 0 && (
          <div className="row-wrap" style={{ gap: 8 }}>
            {photos.map((ph, idx) => (
              <div key={`${ph.url}-${idx}`} style={{ position: 'relative', width: 64, height: 64 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={ph.preview}
                  alt={`Meter proof ${idx + 1}`}
                  style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)' }}
                />
                <button
                  type="button"
                  aria-label={`Remove meter photo ${idx + 1}`}
                  onClick={() => onRemovePhoto(idx)}
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
