'use client';

import { ALL_FORM_COLUMNS, type AccomplishmentEntry } from '@/lib/accomplishment-form';
import { LOG_REVIEW_STATE_LABEL, type LogReviewState } from '@/lib/accomplishment-log-review';
import { Badge, type BadgeTone } from '@/components/ui/Badge';

interface Props {
  entries: AccomplishmentEntry[];
  isLocked: boolean;
  onUpdate: (idx: number, patch: Partial<AccomplishmentEntry>) => void;
  onRemove: (idx: number) => void;
  /** Review state of the log behind each row (by entry id); rows without a log have none. */
  logStates?: ReadonlyMap<string, LogReviewState>;
}

const STATE_TONE: Record<LogReviewState, BadgeTone> = { verified: 'ok', awaiting: 'warn', flagged: 'danger', draft: 'neutral' };

function LogStateChip({ state }: { state: LogReviewState | undefined }) {
  if (!state) return null;
  return (
    <Badge tone={STATE_TONE[state]} size="sm" title="Review status of the activity log this row came from">
      {LOG_REVIEW_STATE_LABEL[state]}
    </Badge>
  );
}

export default function AccomplishmentEntryEditor({ entries, isLocked, onUpdate, onRemove, logStates }: Props) {
  return (
    <>
      {/* Mobile Stacked Card Editor (<= 640px) */}
      <div className="responsive-cards mobile-toolbar-compact u-gap-10px">
        {entries.map((row, idx) => (
          <div
            key={`m-${row.id}`}
            className="x-aec768"
          >
            <div className="u-2efdb64">
              <strong className="u-font-size-12px">
                Entry #{idx + 1}{row.source_activity_id ? ' · Synced' : ''}
              </strong>
              <LogStateChip state={logStates?.get(row.id)} />
              {!isLocked && (
                <button
                  type="button"
                  className="btn x-7048da"
                  onClick={() => onRemove(idx)}
                >
                  Remove
                </button>
              )}
            </div>
            <div className="x-6d42b2">
              <label className="x-699506">
                Form Column
                <select
                  className="input u-min-width-0"
                  disabled={isLocked}
                  value={row.column_id ?? '__others__'}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdate(idx, {
                      column_id: val === '__others__' ? null : val,
                      others_specify: val === '__others__' ? (row.others_specify || 'W.M') : '',
                    });
                  }}
                >
                  <option value="__others__">OTHERS (SPECIFY)</option>
                  <optgroup label="TECHNICAL">
                    {ALL_FORM_COLUMNS.filter((c) => c.group === 'technical').map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </optgroup>
                  <optgroup label="PROJECT">
                    {ALL_FORM_COLUMNS.filter((c) => c.group === 'project').map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <label className="x-699506">
                Others
                <input
                  className="input"
                  disabled={isLocked || row.column_id !== null}
                  placeholder="W.M"
                  value={row.column_id === null ? row.others_specify : ''}
                  onChange={(e) => onUpdate(idx, { others_specify: e.target.value })}
                />
              </label>
            </div>
            <div className="entry-location-grid">
              <label className="entry-site-field x-556be5">
                Project / Site
                <input className="input" disabled={isLocked} value={row.location_project} onChange={(e) => onUpdate(idx, { location_project: e.target.value })} />
              </label>
              <label className="x-556be5">
                PH
                <input className="input" disabled={isLocked} value={row.location_ph} onChange={(e) => onUpdate(idx, { location_ph: e.target.value })} />
              </label>
              <label className="x-556be5">
                BLK
                <input className="input" disabled={isLocked} value={row.location_blk} onChange={(e) => onUpdate(idx, { location_blk: e.target.value })} />
              </label>
              <label className="x-556be5">
                LOT
                <input className="input" disabled={isLocked} value={row.location_lot} onChange={(e) => onUpdate(idx, { location_lot: e.target.value })} />
              </label>
            </div>
            <div className="x-73bde2">
              <label className="x-699506">
                Time Started
                <input className="input" disabled={isLocked} placeholder="3:10 PM" value={row.time_started} onChange={(e) => onUpdate(idx, { time_started: e.target.value })} />
              </label>
              <label className="x-699506">
                Time Finished
                <input className="input" disabled={isLocked} placeholder="3:54 PM" value={row.time_finished} onChange={(e) => onUpdate(idx, { time_finished: e.target.value })} />
              </label>
            </div>
            <label className="x-556be5">
              Remarks
              <input className="input" disabled={isLocked} placeholder="Well / site status, FM & PG readings..." value={row.remarks} onChange={(e) => onUpdate(idx, { remarks: e.target.value })} />
            </label>
          </div>
        ))}
      </div>

      {/* Desktop Editable Rows Table */}
      <div className="responsive-table-wrap entry-table-shell">
        <table>
          <thead>
            <tr>
              <th className="x-a0b8bc">Form Column</th>
              <th className="x-5d249a" title="Others (Specify) code">Code</th>
              <th className="x-0ff0f3">Project / Site</th>
              <th className="u-width-68px">PH</th>
              <th className="u-width-68px">BLK</th>
              <th className="u-width-68px">LOT</th>
              <th className="u-width-100px">Started</th>
              <th className="u-width-100px">Finished</th>
              <th className="x-6c98a1">Remarks</th>
              <th className="x-408160"></th>
            </tr>
          </thead>
          <tbody>
            {entries.map((row, idx) => (
              <tr key={row.id}>
                <td>
                  <LogStateChip state={logStates?.get(row.id)} />
                  <select
                    className="input entry-table-input"
                    disabled={isLocked}
                    value={row.column_id ?? '__others__'}
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpdate(idx, {
                        column_id: val === '__others__' ? null : val,
                        others_specify: val === '__others__' ? (row.others_specify || 'W.M') : '',
                      });
                    }}
                  >
                    <option value="__others__">OTHERS (SPECIFY)</option>
                    <optgroup label="TECHNICAL">
                      {ALL_FORM_COLUMNS.filter((c) => c.group === 'technical').map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </optgroup>
                    <optgroup label="PROJECT">
                      {ALL_FORM_COLUMNS.filter((c) => c.group === 'project').map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </optgroup>
                  </select>
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked || row.column_id !== null}
                    placeholder="W.M"
                    value={row.column_id === null ? row.others_specify : ''}
                    onChange={(e) => onUpdate(idx, { others_specify: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked}
                    placeholder="e.g. Sta. Barbara"
                    value={row.location_project}
                    onChange={(e) => onUpdate(idx, { location_project: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked}
                    value={row.location_ph}
                    onChange={(e) => onUpdate(idx, { location_ph: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked}
                    value={row.location_blk}
                    onChange={(e) => onUpdate(idx, { location_blk: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked}
                    value={row.location_lot}
                    onChange={(e) => onUpdate(idx, { location_lot: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked}
                    placeholder="3:10 PM"
                    value={row.time_started}
                    onChange={(e) => onUpdate(idx, { time_started: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked}
                    placeholder="3:54 PM"
                    value={row.time_finished}
                    onChange={(e) => onUpdate(idx, { time_finished: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input entry-table-input"
                    disabled={isLocked}
                    placeholder="Well / site status, FM & PG readings..."
                    value={row.remarks}
                    onChange={(e) => onUpdate(idx, { remarks: e.target.value })}
                  />
                </td>
                <td className="x-72a68a">
                  {!isLocked && (
                    <button
                      type="button"
                      className="btn btn-danger-soft x-e49af4"
                      aria-label={`Remove row ${idx + 1}`}
                      onClick={() => onRemove(idx)}
                      title="Remove row"
                    >
                      ×
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
