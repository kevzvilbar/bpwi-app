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
      <div className="modal-sheet u-e875932" onClick={(e) => e.stopPropagation()}>
        <h2 id="pm-del-title" className="u-font-size-16px-margin-0">
          {confirmDel.scope === 'one'
            ? 'Delete this task?'
            : confirmDel.scope === 'series'
              ? 'Delete the entire series?'
              : 'Delete this and following tasks?'}
        </h2>
        <p className="u-4882067">
          This action cannot be undone.
        </p>
        <div className="u-116a793">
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
