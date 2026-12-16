'use client';

import { useState } from 'react';
import {
  groupBulkJoRowsByArea,
  resolveRowOperatorIds,
  summarizeBulkJoRows,
  type BulkJoActivityType,
  type BulkJoAreaKey,
  type BulkJoDetectedDelimiter,
  type BulkJoOperatorOption,
  type BulkJoRow,
} from '@/lib/job-order-bulk';
import { SERVICE_AREAS } from '@/lib/site-topology';
import { Badge } from '@/components/ui';

interface BulkJobOrderPreviewProps {
  rows: readonly BulkJoRow[];
  activityType: BulkJoActivityType;
  detectedDelimiter: BulkJoDetectedDelimiter;
  notice: string | null;
  operators: readonly BulkJoOperatorOption[];
  areaOperatorIds: Partial<Record<BulkJoAreaKey, readonly string[]>>;
  rowOperatorOverrides: Readonly<Record<number, readonly string[]>>;
  onSetAreaOperators: (areaKey: BulkJoAreaKey, operatorIds: string[]) => void;
  onApplyOperatorsToAll: (operatorIds: string[]) => void;
  onSetRowOperators: (line: number, operatorIds: string[] | null) => void;
}

const TYPE_LABEL: Record<BulkJoActivityType, string> = {
  disconnection: 'Disconnection',
  reconnection: 'Reconnection',
};

const DELIMITER_LABEL: Record<BulkJoDetectedDelimiter, string> = {
  '\t': 'Tab',
  ',': 'Comma (,)',
  ';': 'Semicolon (;)',
  '|': 'Pipe (|)',
};

function toggleId(list: readonly string[] | undefined, id: string): string[] {
  const cur = list ?? [];
  return cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
}

function areaHeading(areaKey: BulkJoAreaKey): string {
  if (areaKey === 'UNASSIGNED') return 'Unassigned Area';
  return `${areaKey} · ${SERVICE_AREAS[areaKey].name}`;
}

export default function BulkJobOrderPreview({
  rows,
  activityType,
  detectedDelimiter,
  notice,
  operators,
  areaOperatorIds,
  rowOperatorOverrides,
  onSetAreaOperators,
  onApplyOperatorsToAll,
  onSetRowOperators,
}: BulkJobOrderPreviewProps) {
  const [collapsed, setCollapsed] = useState<Partial<Record<BulkJoAreaKey, boolean>>>({});
  const [editingLine, setEditingLine] = useState<number | null>(null);
  const [allDraftIds, setAllDraftIds] = useState<string[]>([]);

  const summary = summarizeBulkJoRows(rows);
  const groups = groupBulkJoRowsByArea(rows);
  const opNameById = new Map(operators.map((o) => [o.id, o.full_name]));

  const anyAssigned = rows.some(
    (r) => r.errors.length === 0 && resolveRowOperatorIds(r, areaOperatorIds, rowOperatorOverrides).length > 0,
  );

  function formatNames(ids: readonly string[]): string {
    const names = ids.map((id) => opNameById.get(id)).filter((n): n is string => Boolean(n));
    return names.length > 0 ? names.join(', ') : 'Unassigned';
  }

  return (
    <div className="bjo-body">
      <div className="bjo-stats" aria-live="polite">
        <Badge tone="ok">{summary.ready} ready</Badge>
        {summary.blocked > 0 && <Badge tone="danger">{summary.blocked} will be skipped</Badge>}
        {summary.withWarnings > 0 && <Badge tone="warn">{summary.withWarnings} with warnings</Badge>}
        <Badge tone="neutral">{TYPE_LABEL[activityType]}</Badge>
        <Badge tone="neutral">{DELIMITER_LABEL[detectedDelimiter]}</Badge>
      </div>

      {notice && <div className="bjo-hint">{notice}</div>}

      {operators.length > 0 && (
        <div className="bjo-crew-bar" role="group" aria-label="Default crew for all areas">
          <div className="bjo-crew-bar-head">
            <span className="bjo-crew-label">Assign all areas</span>
            <div className="bjo-crew-actions">
              <button
                type="button"
                className="btn bjo-mini-btn"
                onClick={() => onApplyOperatorsToAll(allDraftIds)}
                disabled={allDraftIds.length === 0}
              >
                Apply to all
              </button>
              <button
                type="button"
                className="btn bjo-mini-btn"
                onClick={() => {
                  setAllDraftIds([]);
                  onApplyOperatorsToAll([]);
                }}
              >
                Clear all
              </button>
            </div>
          </div>
          <div className="bjo-crew-chips">
            {operators.map((op) => {
              const active = allDraftIds.includes(op.id);
              return (
                <button
                  key={op.id}
                  type="button"
                  aria-pressed={active}
                  className={`bjo-chip${active ? ' is-active' : ''}`}
                  onClick={() => setAllDraftIds((prev) => toggleId(prev, op.id))}
                >
                  {op.full_name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {anyAssigned && (
        <div className="bjo-hint" role="note">
          Assigned job orders are visible only to the assigned fieldmen and to admins, schedulers and department heads;
          unassigned ones stay visible to every operator. Each fieldman gets one summary notification, not one per job order.
        </div>
      )}

      <div className="bjo-groups" aria-label="Rows grouped by area">
        {groups.map((group) => {
          const isCollapsed = Boolean(collapsed[group.areaKey]);
          const groupCrewIds = areaOperatorIds[group.areaKey] ?? [];
          const title = areaHeading(group.areaKey);

          return (
            <section key={group.areaKey} className="bjo-group" aria-label={title}>
              <div className="bjo-group-head">
                <button
                  type="button"
                  className="bjo-group-toggle"
                  aria-expanded={!isCollapsed}
                  onClick={() => setCollapsed((prev) => ({ ...prev, [group.areaKey]: !isCollapsed }))}
                >
                  <span className="bjo-group-chevron" aria-hidden="true">{isCollapsed ? '▸' : '▾'}</span>
                  <strong>{title}</strong>
                  <span className="bjo-group-counts">
                    {group.readyCount} ready{group.blockedCount > 0 ? ` · ${group.blockedCount} skipped` : ''}
                  </span>
                </button>
                {operators.length > 0 && (
                  <span className="bjo-group-crew-summary">Crew: {formatNames(groupCrewIds)}</span>
                )}
              </div>

              {operators.length > 0 && !isCollapsed && (
                <div className="bjo-group-crew" role="group" aria-label={`Crew for ${group.areaKey}`}>
                  <span className="bjo-crew-label">Area crew</span>
                  <div className="bjo-crew-chips">
                    {operators.map((op) => {
                      const active = groupCrewIds.includes(op.id);
                      return (
                        <button
                          key={op.id}
                          type="button"
                          aria-pressed={active}
                          className={`bjo-chip${active ? ' is-active' : ''}`}
                          onClick={() => onSetAreaOperators(group.areaKey, toggleId(groupCrewIds, op.id))}
                        >
                          {op.full_name}
                        </button>
                      );
                    })}
                    {groupCrewIds.length > 0 && (
                      <button
                        type="button"
                        className="btn bjo-mini-btn"
                        onClick={() => onSetAreaOperators(group.areaKey, [])}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}

              {!isCollapsed && (
                <ul className="bjo-rows" aria-label={`Rows in ${group.areaKey}`}>
                  {group.rows.map((r) => {
                    const state = r.errors.length > 0 ? 'is-error' : r.warnings.length > 0 ? 'is-warn' : '';
                    const isOverridden = Object.prototype.hasOwnProperty.call(rowOperatorOverrides, r.line);
                    const effectiveIds = resolveRowOperatorIds(r, areaOperatorIds, rowOperatorOverrides);
                    const isEditing = editingLine === r.line;
                    const crewOrigin = isOverridden
                      ? 'Custom'
                      : r.assignedOperatorIds.length > 0
                        ? 'From list'
                        : effectiveIds.length > 0
                          ? 'Area crew'
                          : null;

                    return (
                      <li key={r.line} className={`bjo-row ${state}`}>
                        <div className="bjo-row-main">
                          <strong>{r.joNumber || '(no JO number)'}</strong>
                          <span>{r.accountNumber || '(no account)'}</span>
                        </div>
                        <div className="bjo-row-sub">
                          {[r.site, r.blockLot, r.accountName].filter(Boolean).join(' · ') || 'No location'}
                        </div>

                        {r.errors.length === 0 && operators.length > 0 && (
                          <div className="bjo-row-crew">
                            <button
                              type="button"
                              className="bjo-row-crew-btn"
                              aria-expanded={isEditing}
                              aria-label={`Fieldman for ${r.joNumber || `row ${r.line}`}`}
                              onClick={() => setEditingLine(isEditing ? null : r.line)}
                            >
                              <span>Fieldman: {formatNames(effectiveIds)}</span>
                              {crewOrigin && <span className="bjo-crew-origin">({crewOrigin})</span>}
                              <span className="bjo-crew-edit-hint">{isEditing ? 'Done' : 'Change'}</span>
                            </button>
                            {isEditing && (
                              <div className="bjo-row-crew-editor" role="group" aria-label={`Override fieldman for ${r.joNumber}`}>
                                <div className="bjo-crew-chips">
                                  {operators.map((op) => {
                                    const active = effectiveIds.includes(op.id);
                                    return (
                                      <button
                                        key={op.id}
                                        type="button"
                                        aria-pressed={active}
                                        className={`bjo-chip${active ? ' is-active' : ''}`}
                                        onClick={() => onSetRowOperators(r.line, toggleId(effectiveIds, op.id))}
                                      >
                                        {op.full_name}
                                      </button>
                                    );
                                  })}
                                  {isOverridden && (
                                    <button
                                      type="button"
                                      className="btn bjo-mini-btn"
                                      onClick={() => onSetRowOperators(r.line, null)}
                                    >
                                      Use area default
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {[...r.errors, ...r.warnings].map((msg) => (
                          <div key={msg} className="bjo-row-issue">{r.errors.includes(msg) ? '✕' : '⚠'} {msg}</div>
                        ))}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
