'use client';

import type { ReactNode } from 'react';
import type { ChangeRequest, ChangeRequestItem } from '@/lib/profile';
import { overrideExplanation } from '@/lib/change-request-conflicts';

export type RejectDialog = { request: ChangeRequest; itemIds: string[] | null; count: number };
export type OverrideDialog = { request: ChangeRequest; item: ChangeRequestItem };

export type ChangeRequestSnap = {
  shift_type_id?: string | null;
  area_code_id?: string | null;
  standby_type?: string | null;
  title?: string | null;
  status?: string | null;
  scheduled_date?: string | null;
  assigned_operator_ids?: string[] | null;
  leave_code?: string | null;
  start_date?: string | null;
  end_date?: string | null;
};

/** Confirmation modal for rejecting selected or all open items in a change request. */
export function ChangeRequestRejectDialog({
  rejectDialog,
  rejectReason,
  busy,
  dialogError,
  onChangeReason,
  onCancel,
  onConfirm,
}: {
  rejectDialog: RejectDialog;
  rejectReason: string;
  busy: boolean;
  dialogError: ReactNode;
  onChangeReason: (reason: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="no-print modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-dialog-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div className="modal-sheet u-display-grid-gap-12px" onClick={(e) => e.stopPropagation()}>
        <h2 id="reject-dialog-title" className="u-font-size-17px-margin-0">
          {rejectDialog.itemIds
            ? `Reject ${rejectDialog.count} selected item${rejectDialog.count === 1 ? '' : 's'}`
            : `Reject ${rejectDialog.count} open item${rejectDialog.count === 1 ? '' : 's'}`}
        </h2>
        <p className="request-dialog-copy">
          From <strong>{rejectDialog.request.requester_name || 'Department Head'}</strong>. Items that were already approved stay applied
          {rejectDialog.itemIds ? '; other open items stay open.' : '.'}
        </p>
        <textarea
          aria-label="Reason for rejection"
          className="request-reason"
          placeholder="e.g. Schedule already locked for payroll; please revise weekend shifts."
          value={rejectReason}
          onChange={(e) => onChangeReason(e.target.value)}
        />
        {dialogError}
        <div className="request-dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn request-confirm-reject"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Rejecting…' : 'Confirm rejection'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Confirmation modal showing original, live, and proposed state before overriding a conflict. */
export function ChangeRequestOverrideDialog({
  overrideDialog,
  busy,
  dialogError,
  opMap,
  categoryLabel,
  renderDate,
  renderSnapshot,
  renderLive,
  renderProposed,
  onCancel,
  onConfirm,
}: {
  overrideDialog: OverrideDialog;
  busy: boolean;
  dialogError: ReactNode;
  opMap: Map<string, string>;
  categoryLabel: (t: ChangeRequestItem['target_table']) => string;
  renderDate: (item: ChangeRequestItem) => string;
  renderSnapshot: (item: ChangeRequestItem, s: ChangeRequestSnap | null | undefined, emptyLabel: string) => ReactNode;
  renderLive: (item: ChangeRequestItem) => ReactNode;
  renderProposed: (item: ChangeRequestItem) => ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { item } = overrideDialog;
  const missing = item.conflict_reason === 'target_missing';
  const row = (label: string, body: ReactNode) => (
    <div className="request-diff">
      <span className="u-color-var-text-secondary">{label}</span>
      <span>{body}</span>
    </div>
  );

  return (
    <div
      className="no-print modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="override-dialog-title"
      onClick={() => !busy && onCancel()}
    >
      <div className="modal-sheet u-display-grid-gap-12px" onClick={(e) => e.stopPropagation()}>
        <h2 id="override-dialog-title" className="u-font-size-17px-margin-0">
          {missing ? 'Discard this item?' : 'Override live change?'}
        </h2>
        <p className="request-dialog-copy">
          <strong>{categoryLabel(item.target_table)}</strong> · {item.operator_id ? (opMap.get(item.operator_id) ?? 'Unknown Operator') : 'PM task'} · {renderDate(item)}
        </p>
        {row('When proposed', renderSnapshot(item, item.original_state as ChangeRequestSnap | null, 'Empty cell'))}
        {item.conflict_reason && row('Now (live)', renderLive(item))}
        {row(missing ? 'Requested' : 'Will be applied', renderProposed(item))}
        <p className="request-dialog-copy">{overrideExplanation(item.conflict_reason)}</p>
        {dialogError}
        <div className="request-dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn request-confirm-override"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Working…' : missing ? 'Discard item' : 'Override & apply'}
          </button>
        </div>
      </div>
    </div>
  );
}
