'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  INCIDENT_FORM_CODE,
  canDeleteIncidentReport,
  canEditIncidentReport,
  getIncidentReviewCapability,
  getIncidentStatusMeta,
  type IncidentReportRow,
} from '@/lib/incident-reports';
import { AlertBanner, Badge } from '@/components/ui';
import IncidentReportPrintSheet from '@/components/incidents/IncidentReportPrintSheet';

export interface IncidentReportReviewModalProps {
  report: IncidentReportRow | null;
  userId: string;
  userRole: string;
  userName: string;
  mySignature: string | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onEdit: (report: IncidentReportRow) => void;
  onDelete: (report: IncidentReportRow) => Promise<void>;
  onNote: (report: IncidentReportRow, notedByName: string) => Promise<void>;
  onReturn: (report: IncidentReportRow, returnNote: string) => Promise<void>;
  onOpenSignature: () => void;
}

export default function IncidentReportReviewModal({
  report,
  userId,
  userRole,
  userName,
  mySignature,
  busy,
  error,
  onClose,
  onEdit,
  onDelete,
  onNote,
  onReturn,
  onOpenSignature,
}: IncidentReportReviewModalProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnNote, setReturnNote] = useState('');
  const [localError, setLocalError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!report) return;
    setIncludePhotos((report.photo_urls?.length ?? 0) > 0);
    setReturnOpen(false);
    setReturnNote('');
    setLocalError('');
    setConfirmDelete(false);
  }, [report]);

  useEffect(() => {
    if (!report) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || busy) return;
      const allDialogs = document.querySelectorAll('.modal-overlay[role="dialog"]');
      if (allDialogs.length > 0 && allDialogs[allDialogs.length - 1] !== overlayRef.current) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [report, busy, onClose]);

  if (!report) return null;

  const statusMeta = getIncidentStatusMeta(report.status);
  const canEdit = canEditIncidentReport(report, { userId, role: userRole });
  const canDelete = canDeleteIncidentReport(report, { userId, role: userRole });
  const review = getIncidentReviewCapability(report, { userId, role: userRole });
  const hasPhotos = (report.photo_urls?.length ?? 0) > 0;

  async function handleConfirmReturn() {
    const trimmed = returnNote.trim();
    if (!trimmed) {
      setLocalError('Enter a short note explaining what needs to be revised.');
      return;
    }
    setLocalError('');
    await onReturn(report!, trimmed);
  }

  const modalNode = (
    <div
      ref={overlayRef}
      className="modal-overlay inc-print-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="incident-review-modal-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="modal-sheet modal-sheet-flex inc-print-modal-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header no-print">
          <div>
            <h2 id="incident-review-modal-title" className="modal-title">
              Incident Report · {INCIDENT_FORM_CODE}
            </h2>
            <div className="text-secondary-xs">
              {report.involved_employees || 'Untitled Incident'} · {report.incident_date}
            </div>
          </div>
          <button
            type="button"
            className="btn"
            disabled={busy}
            aria-label="Close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="inc-editor-stack">
            <div className="inc-review-bar no-print">
              <div className="inc-review-bar-left">
                <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                {report.site_or_well && (
                  <Badge tone="neutral">{report.site_or_well}</Badge>
                )}
                {hasPhotos && (
                  <label className="inc-toggle-check">
                    <input
                      type="checkbox"
                      checked={includePhotos}
                      onChange={(e) => setIncludePhotos(e.target.checked)}
                    />
                    <span>Include attached photos (Page 2 · {report.photo_urls.length})</span>
                  </label>
                )}
              </div>

              <div className="inc-review-bar-right">
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => onEdit(report)}
                  >
                    {report.status === 'returned' ? 'Revise Report' : 'Edit Draft'}
                  </button>
                )}
                {canDelete && !confirmDelete && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-soft"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete
                  </button>
                )}
                {canDelete && confirmDelete && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={busy}
                    onClick={() => void onDelete(report)}
                  >
                    {busy ? 'Deleting…' : 'Confirm Delete'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={() => window.print()}
                >
                  Print / Save PDF
                </button>
              </div>
            </div>

            {(error || localError) && (
              <div className="no-print">
                <AlertBanner tone="danger">{error || localError}</AlertBanner>
              </div>
            )}

            {report.status === 'returned' && report.return_note && (
              <div className="no-print">
                <AlertBanner tone="warn">
                  <strong>Returned for revision:</strong> {report.return_note}
                </AlertBanner>
              </div>
            )}

            {review.selfNoteBlocked && (
              <div className="no-print">
                <AlertBanner tone="info">
                  <strong>Awaiting independent sign-off:</strong> Because you filed this incident report, another Department Head or Admin needs to note and sign it.
                </AlertBanner>
              </div>
            )}

            {review.canNote && (
              <div className="inc-sig-strip no-print">
                <div className="inc-sig-preview-row">
                  {mySignature && (
                    <div className="inc-sig-mini-box">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={mySignature} alt="Saved Noted By signature" className="inc-sig-mini-img" />
                    </div>
                  )}
                  <div>
                    <div className="font-bold text-xs">Head / Admin Review Sign-Off</div>
                    <div className="text-secondary-xs">
                      {mySignature
                        ? `Noting stamps your saved signature and name (${userName || 'Department Head'}) on BPHRD-F-0043 and locks the record.`
                        : 'Set your digital signature first if you want it printed on the Noted By line, or note with printed name.'}
                    </div>
                  </div>
                </div>
                <div className="inc-review-bar-right">
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={onOpenSignature}>
                    {mySignature ? 'Update Signature' : 'Set Signature'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => {
                      setReturnOpen((prev) => !prev);
                      setLocalError('');
                    }}
                  >
                    {returnOpen ? 'Cancel Return' : 'Return for Revision'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy}
                    onClick={() => void onNote(report, userName)}
                  >
                    {busy ? 'Noting…' : 'Note & Sign Report'}
                  </button>
                </div>
              </div>
            )}

            {review.canFlag && (
              <div className="inc-sig-strip no-print">
                <div className="inc-sig-preview-row">
                  <div>
                    <div className="font-bold text-xs">Flag for revision</div>
                    <div className="text-secondary-xs">
                      Send this noted report back to its creator
                      {report.prepared_by_name ? ` (${report.prepared_by_name})` : ''} with a note. Their edit is
                      resubmitted for noting again.
                    </div>
                  </div>
                </div>
                <div className="inc-review-bar-right">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => {
                      setReturnOpen((prev) => !prev);
                      setLocalError('');
                    }}
                  >
                    {returnOpen ? 'Cancel Flag' : 'Flag for Revision'}
                  </button>
                </div>
              </div>
            )}

            {(review.canReturn || review.canFlag) && returnOpen && (
              <div className="inc-return-box no-print">
                <label htmlFor="inc-return-note-input" className="font-bold text-xs">
                  {review.canFlag ? 'Flag Note (Required)' : 'Return Note (Required)'}
                </label>
                <textarea
                  id="inc-return-note-input"
                  className="input inc-textarea"
                  value={returnNote}
                  disabled={busy}
                  placeholder="Specify what details, root cause, or corrective actions need to be clarified before noting..."
                  onChange={(e) => {
                    setReturnNote(e.target.value);
                    setLocalError('');
                  }}
                />
                <div className="inc-return-box-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => setReturnOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy}
                    onClick={() => void handleConfirmReturn()}
                  >
                    {busy ? (review.canFlag ? 'Flagging…' : 'Returning…') : review.canFlag ? 'Confirm Flag' : 'Confirm Return'}
                  </button>
                </div>
              </div>
            )}

            <IncidentReportPrintSheet report={report} includePhotos={includePhotos} />
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalNode;
  return createPortal(modalNode, document.body);
}
