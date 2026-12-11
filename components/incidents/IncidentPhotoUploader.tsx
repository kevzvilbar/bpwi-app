'use client';

import { useRef } from 'react';
import { INCIDENT_MAX_PHOTOS } from '@/lib/incident-reports';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';

interface IncidentPhotoUploaderProps {
  photoUrls: string[];
  photoStoragePaths: string[];
  busy: boolean;
  uploading: boolean;
  onFilesSelected: (files: FileList | null) => void;
  onRemovePhoto: (index: number) => void;
}

export default function IncidentPhotoUploader({
  photoUrls,
  photoStoragePaths,
  busy,
  uploading,
  onFilesSelected,
  onRemovePhoto,
}: IncidentPhotoUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="inc-photo-uploader">
      <div className="inc-photo-uploader-head">
        <div>
          <div className="font-bold text-sm">Photo Evidence (Optional)</div>
          <div className="text-secondary-xs">
            Up to {INCIDENT_MAX_PHOTOS} compressed photos. Printed cleanly on an optional Page 2 annex so Page 1 stays exact to BPHRD-F-0043.
          </div>
        </div>
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="inc-photo-input"
            aria-label="Attach incident photo evidence"
            onChange={(e) => {
              onFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy || uploading || photoUrls.length >= INCIDENT_MAX_PHOTOS}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? 'Uploading…' : `+ Attach Photo (${photoUrls.length}/${INCIDENT_MAX_PHOTOS})`}
          </button>
        </div>
      </div>

      {photoUrls.length > 0 && (
        <div className="inc-photo-grid">
          {photoUrls.map((url, idx) => (
            <div key={photoStoragePaths[idx] || `${url}-${idx}`} className="inc-photo-tile">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveActivityPhotoUrl(url, photoStoragePaths[idx])}
                alt={`Attached incident photo ${idx + 1}`}
                className="inc-photo-img"
              />
              <button
                type="button"
                className="inc-photo-remove-btn"
                aria-label={`Remove photo ${idx + 1}`}
                disabled={busy || uploading}
                onClick={() => onRemovePhoto(idx)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
