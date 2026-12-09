'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { PmAreaWithSubSites, PmLocationRow } from '@/lib/pm-locations';
import SiteLocationsManager from '@/components/SiteLocationsManager';

interface PmLocationsManagerModalProps {
  open: boolean;
  orgId: string;
  canEdit: boolean;
  tableReady: boolean;
  pmLocations: PmLocationRow[];
  setPmLocations: React.Dispatch<React.SetStateAction<PmLocationRow[]>>;
  areas: PmAreaWithSubSites[];
  onClose: () => void;
}

export default function PmLocationsManagerModal({
  open,
  orgId,
  canEdit,
  tableReady,
  pmLocations,
  setPmLocations,
  areas,
  onClose,
}: PmLocationsManagerModalProps) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose, open]);

  if (!open) return null;

  return (
    <div
      className="no-print modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pm-manage-locs-title"
      onClick={() => !busy && onClose()}
    >
      <div
        className="modal-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 600, maxHeight: '88vh', overflowY: 'auto', display: 'grid', gap: 12 }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 id="pm-manage-locs-title" style={{ margin: 0, fontSize: 16 }}>
            Manage Sites &amp; Locations
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link
              href="/sites?tab=locations"
              className="btn btn-sm"
              onClick={onClose}
              title="Open full-page Sites & Locations manager"
            >
              Open in Sites →
            </Link>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Done
            </button>
          </div>
        </div>

        <SiteLocationsManager
          orgId={orgId}
          canEdit={canEdit}
          tableReady={tableReady}
          pmLocations={pmLocations}
          setPmLocations={setPmLocations}
          areas={areas}
          compact
          onBusyChange={setBusy}
        />
      </div>
    </div>
  );
}
