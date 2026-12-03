'use client';

import type { PmConfirmDelete } from '@/lib/pm-planner-helpers';

interface PmDeleteConfirmModalProps {
  confirmDel: PmConfirmDelete;
  onCancelDelete: () => void;
  onExecuteDelete: () => void;
}

/** Confirmation modal before deleting a single PM occurrence, following tasks, or whole series. */
export default function PmDeleteConfirmModal({
  confirmDel,
  onCancelDelete,
  onExecuteDelete,
}: PmDeleteConfirmModalProps) {
  return (
    <div
      className="no-print modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pm-del-title"
      onClick={onCancelDelete}
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 400, display: 'grid', gap: 12 }}>
        <h2 id="pm-del-title" style={{ margin: 0, fontSize: 16 }}>
          {confirmDel.scope === 'one'
            ? 'Delete this task?'
            : confirmDel.scope === 'series'
              ? 'Delete the entire series?'
              : 'Delete this and following tasks?'}
        </h2>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
          This action cannot be undone.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onCancelDelete}>
            Cancel
          </button>
          <button
            className="btn"
            style={{ background: 'var(--danger-bg)', borderColor: 'var(--danger-border)', color: 'var(--danger-fg)', fontWeight: 700 }}
            onClick={onExecuteDelete}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
