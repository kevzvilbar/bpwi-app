'use client';

import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { printDocument, type PrintPagePreset } from '@/lib/print-document';
import { SamplePrintWatermark } from '@/components/SampleBadge';

export interface PrintableDocumentShellProps {
  ariaLabel: string;
  previewTitle: string;
  documentTitle: string;
  pagePreset?: PrintPagePreset;
  maxWidth?: number;
  compactPrint?: boolean;
  isSample?: boolean;
  scrollHint?: string;
  sheetStyle?: CSSProperties;
  headerExtra?: ReactNode;
  printLabel?: string;
  printDisabled?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Unified modal preview and multi-page-safe print/PDF shell for all field & operations reports.
 */
export default function PrintableDocumentShell({
  ariaLabel,
  previewTitle,
  documentTitle,
  pagePreset = 'a4-portrait',
  maxWidth = 820,
  compactPrint = false,
  isSample = false,
  scrollHint = 'Swipe sideways to see the whole form. Print / Save PDF gives the full page.',
  sheetStyle,
  headerExtra,
  printLabel = 'Print / Save PDF',
  printDisabled = false,
  onClose,
  children,
}: PrintableDocumentShellProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-overlay bpwi-printable-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={onClose}
    >
      <div
        className={`modal-sheet bpwi-printable-sheet${compactPrint ? ' is-compact-print' : ''}`}
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth }}
      >
        {isSample && <SamplePrintWatermark />}

        <div className="no-print bpwi-print-toolbar">
          <div className="row-wrap" style={{ gap: 8 }}>
            <strong className="bpwi-print-toolbar-title">{previewTitle}</strong>
            {headerExtra}
          </div>
          <div className="row-sm">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={printDisabled}
              onClick={() => printDocument({ title: documentTitle, preset: pagePreset, sheetMode: true })}
            >
              {printLabel}
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <p className="report-scroll-hint no-print">{scrollHint}</p>
        <div className="report-scroll">
          <div className="report-sheet" style={sheetStyle}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
