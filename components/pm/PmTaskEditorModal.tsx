'use client';

import { useMemo } from 'react';
import type React from 'react';
import { syncRecurrenceForStartDate } from '@/lib/pm-recurrence';
import { normalizeLocationKey, type PmLocationOption } from '@/lib/pm-locations';
import { resolveActivityTypeFromPm } from '@/lib/activity-types';
import { filterLocationsForActivity, getActivityLocationScopeLabel } from '@/lib/site-topology';
import { findActiveGensetAtLocation, formatGensetTag, type GensetRow } from '@/lib/gensets';
import type { PmActivityChip, PmDraft, PmOp, PmTask } from '@/lib/pm-planner-helpers';
import PmRepeatBuilder from '@/components/PmRepeatBuilder';
import PmLocationPicker from '@/components/PmLocationPicker';

interface PmTaskEditorModalProps {
  canEdit: boolean;
  draft: PmDraft;
  setDraft: React.Dispatch<React.SetStateAction<PmDraft | null>>;
  busy: boolean;
  onSave: () => void;
  onRequestRemove: (scope: 'one' | 'series' | 'following', target?: { id: string; legacy_key: string | null; date: string }) => void;
  activityChips: PmActivityChip[];
  operators: PmOp[];
  holidayByDate: Map<string, { holiday_date: string; name: string; holiday_type: string }>;
  getOperatorConflict: (date: string, opId: string) => string | null;
  savedLocationCatalog: PmLocationOption[];
  onOpenManageLocations: () => void;
  gensets: GensetRow[];
  onOpenManageGensets?: () => void;
  modalError?: string;
}

/** Create / Edit modal for scheduling single or recurring PM tasks. */
export default function PmTaskEditorModal({
  canEdit,
  draft,
  setDraft,
  busy,
  onSave,
  onRequestRemove,
  activityChips,
  operators,
  holidayByDate,
  getOperatorConflict,
  savedLocationCatalog,
  onOpenManageLocations,
  gensets,
  onOpenManageGensets,
  modalError,
}: PmTaskEditorModalProps) {
  const chipActivityTypes = useMemo(
    () => activityChips.map((c) => ({ code: c.type, label: c.label, short_label: c.short })),
    [activityChips],
  );
  const resolveDraftActivity = (typeKey: string, customTitle: string) =>
    typeKey === '__custom'
      ? resolveActivityTypeFromPm({ activity_type: '', title: customTitle }, undefined, '')
      : resolveActivityTypeFromPm(
          { activity_type: typeKey, title: activityChips.find((c) => c.type === typeKey)?.label ?? '' },
          chipActivityTypes,
          '',
        );
  const resolvedActivityType = resolveDraftActivity(draft.typeKey, draft.custom);
  const filteredLocationCatalog = useMemo(
    () =>
      filterLocationsForActivity(savedLocationCatalog, resolvedActivityType, {
        legacyAllowed: draft.originalLocations,
      }),
    [savedLocationCatalog, resolvedActivityType, draft.originalLocations],
  );
  const locationScopeLabel = getActivityLocationScopeLabel(resolvedActivityType);

  return (
    <div
      className="no-print modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pm-dialog-title"
      onClick={() => !busy && setDraft(null)}
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ display: 'grid', gap: 10 }}>
        <h2 id="pm-dialog-title" style={{ margin: 0, fontSize: 17 }}>
          {draft.id ? 'Edit task' : 'Schedule PM task'}
        </h2>
        {modalError && (
          <div
            role="alert"
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              padding: '8px 10px',
              borderRadius: 6,
              background: 'var(--danger-bg)',
              color: 'var(--danger-fg)',
              border: '1px solid var(--danger-border)',
            }}
          >
            {modalError}
          </div>
        )}
        <label style={{ fontSize: 13, display: 'grid', gap: 4 }}>
          Activity
          <select
            className="input"
            value={draft.typeKey}
            onChange={(e) => {
              const nextKey = e.target.value;
              const nextLabel = activityChips.find((c) => c.type === nextKey)?.label ?? '';
              const nextResolvedType = resolveDraftActivity(
                nextKey,
                nextKey === '__custom' ? draft.custom : nextLabel,
              );
              const nextCatalog = filterLocationsForActivity(savedLocationCatalog, nextResolvedType, {
                legacyAllowed: draft.originalLocations,
              });
              const allowedKeys = new Set(nextCatalog.map((c) => normalizeLocationKey(c.name)));
              const prunedLocations = !draft.id
                ? draft.locations.filter((loc) => allowedKeys.has(normalizeLocationKey(loc)))
                : draft.locations;
              const isGensetNew =
                !draft.id && (/genset|generator/i.test(nextKey) || /genset|generator/i.test(nextLabel));
              setDraft({
                ...draft,
                typeKey: nextKey,
                locations: prunedLocations,
                locationQuery: '',
                ...(isGensetNew && draft.recurrence.mode === 'none'
                  ? {
                      recurrence: {
                        ...draft.recurrence,
                        mode: 'weekly' as const,
                        endMode: 'count' as const,
                        count: 4,
                      },
                    }
                  : {}),
              });
            }}
          >
            {activityChips.map((c) => (
              <option key={c.type} value={c.type}>
                {c.label}
              </option>
            ))}
            <option value="__custom">+ Custom activity…</option>
          </select>
        </label>
        {draft.typeKey === '__custom' && (
          <input
            className="input"
            placeholder="Custom activity name (e.g. MMF Backwashing)"
            value={draft.custom}
            onChange={(e) => setDraft({ ...draft, custom: e.target.value })}
          />
        )}
        <PmLocationPicker
          selected={draft.locations}
          query={draft.locationQuery}
          catalog={filteredLocationCatalog}
          scopeLabel={locationScopeLabel}
          splitLocations={draft.splitLocations}
          showSplitOption={!draft.id}
          canManage={canEdit}
          legacyExisting={draft.originalLocations}
          onChangeSelected={(locations, clearQuery) =>
            setDraft({ ...draft, locations, ...(clearQuery ? { locationQuery: '' } : {}) })
          }
          onChangeQuery={(locationQuery) => setDraft({ ...draft, locationQuery })}
          onChangeSplit={(splitLocations) => setDraft({ ...draft, splitLocations })}
          onOpenManage={onOpenManageLocations}
        />
        {draft.typeKey === 'GENSET' && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              background: 'var(--surface-muted)',
              border: '1px solid var(--border-light)',
              display: 'grid',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                Assigned Gensets by Site
              </span>
              {canEdit && onOpenManageGensets && (
                <button
                  type="button"
                  onClick={onOpenManageGensets}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--teal)',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  Manage gensets
                </button>
              )}
            </div>
            {draft.locations.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Select a site above to auto-tag its assigned genset Control #.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {draft.locations.map((loc) => {
                  const assigned = findActiveGensetAtLocation(gensets, loc);
                  return (
                    <span
                      key={loc}
                      style={{
                        padding: '2px 8px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 600,
                        background: assigned ? 'var(--ok-bg)' : 'var(--warn-bg)',
                        color: assigned ? 'var(--ok-fg)' : 'var(--warn-fg)',
                        border: assigned ? '1px solid var(--ok-border)' : '1px solid var(--warn-border)',
                      }}
                    >
                      {loc} → {assigned ? formatGensetTag(assigned) : 'No active genset'}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <label style={{ fontSize: 13, display: 'grid', gap: 4 }}>
          {draft.typeKey === 'GENSET' ? 'Asset / Genset Control #' : 'Asset'}{' '}
          <input
            className="input"
            placeholder={
              draft.typeKey === 'GENSET'
                ? 'Auto-filled per site from assigned genset (optional override)'
                : undefined
            }
            value={draft.asset}
            onChange={(e) => setDraft({ ...draft, asset: e.target.value })}
          />
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 13, flex: '1 1 160px', minWidth: 0, display: 'grid', gap: 4 }}>
            Date{' '}
            <input
              type="date"
              className="input"
              value={draft.date}
              onChange={(e) => {
                const nextDate = e.target.value;
                setDraft({
                  ...draft,
                  date: nextDate,
                  recurrence: nextDate
                    ? syncRecurrenceForStartDate(draft.recurrence, draft.date, nextDate)
                    : draft.recurrence,
                });
              }}
            />
          </label>
          <label style={{ fontSize: 13, flex: '1 1 160px', minWidth: 0, display: 'grid', gap: 4 }}>
            Status
            <select
              className="input"
              value={draft.status}
              onChange={(e) => {
                const nextStatus = e.target.value as PmTask['status'];
                setDraft({
                  ...draft,
                  status: nextStatus,
                  completedBy:
                    nextStatus === 'done' && draft.completedBy.length === 0
                      ? draft.assignees
                      : draft.completedBy,
                });
              }}
            >
              <option value="planned">Planned</option>
              <option value="done">Done</option>
              <option value="postponed">Postponed</option>
            </select>
          </label>
        </div>
        {holidayByDate.get(draft.date) && (
          <div style={{ fontSize: 12, padding: '6px 10px', borderRadius: 6, background: 'var(--warn-bg)', color: 'var(--warn-fg)', border: '1px solid var(--warn-border)', fontWeight: 600 }}>
            Holiday Note: {holidayByDate.get(draft.date)!.name} ({holidayByDate.get(draft.date)!.holiday_type.replace(/_/g, ' ')}) falls on this date.
          </div>
        )}
        <fieldset style={{ border: '1px solid var(--border-light)', borderRadius: 8, maxHeight: 120, overflow: 'auto', fontSize: 12 }}>
          <legend>Planned Assignees</legend>
          {operators.map((o) => {
            const cReason = getOperatorConflict(draft.date, o.id);
            return (
              <label
                key={o.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  margin: '2px 10px 2px 0',
                  color: cReason ? 'var(--danger)' : undefined,
                  fontWeight: cReason ? 700 : undefined,
                }}
                title={cReason ? `Schedule conflict on ${draft.date}: ${cReason}` : undefined}
              >
                <input
                  type="checkbox"
                  checked={draft.assignees.includes(o.id)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      assignees: e.target.checked
                        ? [...draft.assignees, o.id]
                        : draft.assignees.filter((x) => x !== o.id),
                    })
                  }
                />
                {cReason ? `${o.full_name} (Conflict: ${cReason})` : o.full_name}
              </label>
            );
          })}
        </fieldset>
        {draft.status === 'done' && (
          <fieldset style={{ border: '1px solid var(--border-light)', borderRadius: 8, maxHeight: 120, overflow: 'auto', fontSize: 12 }}>
            <legend>Actual Performers (Credited for KPI)</legend>
            {operators.map((o) => {
              const isPlanned = draft.assignees.includes(o.id);
              const checked = draft.completedBy.includes(o.id);
              return (
                <label
                  key={o.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    margin: '2px 10px 2px 0',
                    color: checked && !isPlanned ? 'var(--warn-fg)' : undefined,
                    fontWeight: checked && !isPlanned ? 700 : undefined,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        completedBy: e.target.checked
                          ? [...draft.completedBy, o.id]
                          : draft.completedBy.filter((x) => x !== o.id),
                      })
                    }
                  />
                  {o.full_name}
                  {!isPlanned && checked ? ' (Sub)' : ''}
                </label>
              );
            })}
          </fieldset>
        )}
        {(/genset|generator/i.test(draft.typeKey) ||
          /genset|generator/i.test(activityChips.find((c) => c.type === draft.typeKey)?.label ?? '')) && (
          <div
            style={{
              fontSize: 12,
              padding: '6px 10px',
              borderRadius: 6,
              background: 'var(--warn-bg)',
              color: 'var(--warn-fg)',
              border: '1px solid var(--warn-border)',
              lineHeight: 1.4,
            }}
          >
            <strong>Weekly Genset PMS Standard:</strong> Run <b>15–20 min no-load</b> weekly when unused (or log{' '}
            <i>Inspection Only</i> if already run on outage); check oil, coolant/battery, fuel level, leaks, noise &amp; smoke.
          </div>
        )}
        <label style={{ fontSize: 13, display: 'grid', gap: 4 }}>
          Remarks{' '}
          <input
            className="input"
            placeholder={
              /genset|generator/i.test(draft.typeKey)
                ? 'e.g. Weekly 15–20m no-load exercise, oil/fuel check'
                : undefined
            }
            value={draft.remarks}
            onChange={(e) => setDraft({ ...draft, remarks: e.target.value })}
          />
        </label>
        {draft.id && draft.legacy_key?.startsWith('S') && (
          <div
            style={{
              fontSize: 12,
              padding: '6px 10px',
              borderRadius: 6,
              background: 'var(--info-bg)',
              color: 'var(--info-fg)',
              border: '1px solid var(--info-border)',
              fontWeight: 600,
            }}
          >
            ↻ Part of a recurring PM series. Edits apply to this occurrence; use delete actions below to remove following tasks or the entire series.
          </div>
        )}
        {!draft.id && (
          <PmRepeatBuilder
            startDate={draft.date}
            recurrence={draft.recurrence}
            onChange={(recurrence) => setDraft({ ...draft, recurrence })}
            holidayByDate={holidayByDate}
          />
        )}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {draft.id && (
              <button className="btn" style={{ color: 'var(--danger)' }} onClick={() => onRequestRemove('one')}>
                Delete
              </button>
            )}
            {draft.id && draft.legacy_key?.startsWith('S') && (
              <>
                <button className="btn" style={{ color: 'var(--danger)' }} onClick={() => onRequestRemove('following')}>
                  Delete this &amp; following
                </button>
                <button className="btn" style={{ color: 'var(--danger)' }} onClick={() => onRequestRemove('series')}>
                  Delete series
                </button>
              </>
            )}
          </span>
          <span style={{ display: 'flex', gap: 6 }}>
            <button className="btn" onClick={() => setDraft(null)} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={onSave} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
