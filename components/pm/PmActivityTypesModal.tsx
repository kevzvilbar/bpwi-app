'use client';

import type React from 'react';
import type { PmActivityType } from '@/lib/pm-planner-helpers';

interface PmActivityTypesModalProps {
  setEditActsOpen: (open: boolean) => void;
  actDraft: PmActivityType[];
  setActDraft: React.Dispatch<React.SetStateAction<PmActivityType[]>>;
  savingActs: boolean;
  onSaveActivities: () => void;
}

/** Modal for managing custom PM activity category labels, short pill labels, and badge colors. */
export default function PmActivityTypesModal({
  setEditActsOpen,
  actDraft,
  setActDraft,
  savingActs,
  onSaveActivities,
}: PmActivityTypesModalProps) {
  return (
    <div
      className="no-print modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-acts-title"
      onClick={() => !savingActs && setEditActsOpen(false)}
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640, display: 'grid', gap: 12 }}>
        <div className="u-5ff2624">
          <h2 id="edit-acts-title" className="u-font-size-17px-margin-0">
            Edit PM Activity Names &amp; Colors
          </h2>
          <button
            className="btn btn-add"
            onClick={() =>
              setActDraft((a) => [
                ...a,
                {
                  code: `CUSTOM_${a.length + 1}`,
                  label: 'New Activity',
                  short_label: 'New Activity',
                  color: '#0284c7',
                  sort_order: a.length,
                },
              ])
            }
          >
            + Add activity
          </button>
        </div>

        <div style={{ display: 'grid', gap: 8, maxHeight: '58vh', overflow: 'auto', paddingRight: 4 }}>
          {actDraft.map((a, i) => (
            <div
              key={`${a.code}-${i}`}
              style={{
                display: 'grid',
                gap: 8,
                padding: '8px 10px',
                background: 'var(--surface-muted)',
                borderRadius: 8,
                border: '1px solid var(--border-light)',
              }}
            >
              <div className="u-f1fe4eb">
                <input
                  type="color"
                  aria-label={`Color for ${a.label}`}
                  value={a.color}
                  onChange={(e) =>
                    setActDraft((list) => list.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))
                  }
                  style={{ width: 36, height: 30, padding: 0, border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', flexShrink: 0 }}
                />
                <span
                  style={{
                    background: a.color,
                    color: '#ffffff',
                    borderRadius: 999,
                    padding: '4px 10px',
                    fontSize: 11.5,
                    fontWeight: 700,
                    textAlign: 'center',
                    maxWidth: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {a.short_label || a.label || a.code}
                </span>
              </div>
              <div className="u-05c4c76">
                <input
                  className="input u-min-width-0"
                  aria-label="Full activity name"
                  placeholder="Full name (e.g. Line Flushing)"
                  value={a.label}
                  onChange={(e) =>
                    setActDraft((list) => list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                  }
                />
                <input
                  className="input u-min-width-0"
                  aria-label="Short pill label"
                  placeholder="Pill label (e.g. Flushing)"
                  value={a.short_label}
                  onChange={(e) =>
                    setActDraft((list) => list.map((x, j) => (j === i ? { ...x, short_label: e.target.value } : x)))
                  }
                />
              </div>
            </div>
          ))}
        </div>

        <div className="u-116a793">
          <button className="btn" onClick={() => setEditActsOpen(false)} disabled={savingActs}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={onSaveActivities} disabled={savingActs}>
            {savingActs ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  );
}
