'use client';

import {
  GENSET_STATUS_LABELS,
  type GensetAssignmentRow,
  type GensetRow,
  type GensetStatus,
  type GensetTransferRow,
} from '@/lib/gensets';
import type { PmLocationOption } from '@/lib/pm-locations';
import { GensetLocationOptions } from '@/components/gensets/GensetCreateAndSwapForms';

export interface GensetListCardProps {
  genset: GensetRow;
  gensets: GensetRow[];
  savedLocations: PmLocationOption[];
  canEdit: boolean;
  tableReady: boolean;
  busy: boolean;
  isEditing: boolean;
  showHistory: boolean;
  loadingHistory: boolean;
  assignments: GensetAssignmentRow[];
  transfers: GensetTransferRow[];
  editControlNo: string;
  editKva: string;
  editBrand: string;
  editStatus: GensetStatus;
  editLocation: string;
  moveReason: string;
  moveEffectiveAt: string;
  editNotes: string;
  onChangeEditControlNo: (val: string) => void;
  onChangeEditKva: (val: string) => void;
  onChangeEditBrand: (val: string) => void;
  onChangeEditStatus: (val: GensetStatus) => void;
  onChangeEditLocation: (val: string) => void;
  onChangeMoveReason: (val: string) => void;
  onChangeMoveEffectiveAt: (val: string) => void;
  onChangeEditNotes: (val: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onRequestDelete: () => void;
  onToggleHistory: () => void;
}

export function GensetListCard(p: GensetListCardProps) {
  const g = p.genset;
  const transferChanged =
    p.isEditing &&
    (p.editStatus !== g.status ||
      (p.editStatus === 'active' ? p.editLocation.trim() : '') !== (g.current_location ?? ''));

  return (
    <div className="card" style={{ padding: 10, display: 'grid', gap: 8 }}>
      {!p.isEditing ? (
        <div className="u-5ff2624">
          <div className="u-display-grid-gap-2px">
            <div className="u-e773c31">
              <strong className="u-font-size-13-5px">{g.control_no}</strong>
              {g.kva_rating && <span className="u-567f4b5">· {g.kva_rating}</span>}
              {g.brand_model && <span className="u-94a5240">· {g.brand_model}</span>}
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '1px 7px',
                  borderRadius: 999,
                  background: g.status === 'active' ? 'var(--ok-bg)' : g.status === 'under_repair' ? 'var(--warn-bg)' : 'var(--surface-muted)',
                  color: g.status === 'active' ? 'var(--ok-fg)' : g.status === 'under_repair' ? 'var(--warn-fg)' : 'var(--text-secondary)',
                }}
              >
                {GENSET_STATUS_LABELS[g.status]}
              </span>
            </div>
            <div className="u-567f4b5">
              Site: <b>{g.current_location || 'Yard / Unassigned'}</b>
              {g.notes ? ` · ${g.notes}` : ''}
            </div>
          </div>
          <div className="u-2075ffb">
            <button type="button" className="btn u-font-size-12px-padding-4px-9px" onClick={p.onToggleHistory}>
              {p.showHistory ? 'Hide history' : 'History'}
            </button>
            {p.canEdit && p.tableReady && (
              <>
                <button type="button" className="btn u-font-size-12px-padding-4px-9px" onClick={p.onStartEdit}>
                  Move / Edit
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 9px', fontSize: 12, color: 'var(--danger)' }}
                  disabled={p.busy}
                  onClick={p.onRequestDelete}
                >
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="u-display-grid-gap-8px">
          <div className="u-bf2d2df">
            <label className="field-label u-min-width-0">
              Control #
              <input className="input" aria-label="Edit Control #" value={p.editControlNo} onChange={(e) => p.onChangeEditControlNo(e.target.value)} disabled={p.busy} />
            </label>
            <label className="field-label u-min-width-0">
              kVA Rating
              <input className="input" aria-label="Edit kVA" placeholder="kVA" value={p.editKva} onChange={(e) => p.onChangeEditKva(e.target.value)} disabled={p.busy} />
            </label>
            <label className="field-label u-min-width-0">
              Brand / Model
              <input className="input" aria-label="Edit Brand" placeholder="Brand / Model" value={p.editBrand} onChange={(e) => p.onChangeEditBrand(e.target.value)} disabled={p.busy} />
            </label>
            <label className="field-label u-min-width-0">
              Status
              <select
                className="input"
                aria-label="Edit status"
                value={p.editStatus}
                onChange={(e) => {
                  const next = e.target.value as GensetStatus;
                  p.onChangeEditStatus(next);
                  if (next !== 'active') p.onChangeEditLocation('');
                }}
                disabled={p.busy}
              >
                {(Object.keys(GENSET_STATUS_LABELS) as GensetStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {GENSET_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label genset-site-field u-min-width-0">
              Assigned site
              <select
                className="input"
                aria-label="Edit assigned site"
                value={p.editStatus === 'active' ? p.editLocation : ''}
                onChange={(e) => p.onChangeEditLocation(e.target.value)}
                disabled={p.busy || p.editStatus !== 'active'}
              >
                <GensetLocationOptions
                  gensets={p.gensets}
                  savedLocations={p.savedLocations}
                  excludeId={g.id}
                  currentVal={p.editLocation}
                  statusVal={p.editStatus}
                />
              </select>
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: transferChanged ? 'repeat(auto-fit, minmax(175px, 1fr))' : '1fr', gap: 8 }}>
            {transferChanged && (
              <>
                <label className="field-label u-min-width-0">
                  Effective date/time (optional)
                  <input
                    type="datetime-local"
                    className="input"
                    aria-label="Effective date/time"
                    value={p.moveEffectiveAt}
                    onChange={(e) => p.onChangeMoveEffectiveAt(e.target.value)}
                    disabled={p.busy}
                  />
                </label>
                <label className="field-label u-min-width-0">
                  Transfer / status reason (optional)
                  <input
                    className="input"
                    aria-label="Transfer / status reason"
                    placeholder="e.g. Backup swap or engine overhaul"
                    value={p.moveReason}
                    onChange={(e) => p.onChangeMoveReason(e.target.value)}
                    disabled={p.busy}
                  />
                </label>
              </>
            )}
            <label className="field-label u-min-width-0">
              Notes (optional)
              <input
                className="input"
                placeholder="Notes (optional)"
                value={p.editNotes}
                onChange={(e) => p.onChangeEditNotes(e.target.value)}
                disabled={p.busy}
              />
            </label>
          </div>
          <div className="u-5f9384d">
            <button type="button" className="btn" disabled={p.busy} onClick={p.onCancelEdit}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={p.busy} onClick={p.onSaveEdit}>
              {p.busy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      )}

      {p.showHistory && (
        <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 6, fontSize: 12, display: 'grid', gap: 4 }}>
          <strong style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Assignment &amp; Relocation History</strong>
          {p.loadingHistory ? (
            <span className="u-color-var-text-muted">Loading…</span>
          ) : p.assignments.length > 0 ? (
            p.assignments.map((asg) => (
              <div key={asg.id} className="u-color-var-text-secondary">
                <span>
                  {asg.effective_from.slice(0, 10)} → {asg.effective_to ? asg.effective_to.slice(0, 10) : 'Present'}:
                </span>{' '}
                <b>{asg.status === 'active' ? (asg.location_name || 'Assigned') : GENSET_STATUS_LABELS[asg.status]}</b>
                {asg.reason ? ` (${asg.reason})` : ''}
              </div>
            ))
          ) : p.transfers.length === 0 ? (
            <span className="u-color-var-text-muted">No relocations or status changes recorded yet.</span>
          ) : (
            p.transfers.map((tr) => {
              const locMoved = (tr.from_location ?? '') !== (tr.to_location ?? '');
              const statusMoved = tr.from_status && tr.to_status && tr.from_status !== tr.to_status;
              return (
                <div key={tr.id} className="u-color-var-text-secondary">
                  <span>{tr.moved_at.slice(0, 10)}:</span>{' '}
                  {locMoved ? (
                    <>
                      <b>{tr.from_location || 'Yard'}</b> → <b>{tr.to_location || 'Yard'}</b>
                    </>
                  ) : (
                    <b>{tr.to_location || 'Yard'}</b>
                  )}
                  {statusMoved && tr.from_status && tr.to_status
                    ? ` · ${GENSET_STATUS_LABELS[tr.from_status]} → ${GENSET_STATUS_LABELS[tr.to_status]}`
                    : ''}
                  {tr.reason ? ` (${tr.reason})` : ''}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
