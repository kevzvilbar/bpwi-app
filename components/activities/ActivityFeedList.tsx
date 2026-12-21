'use client';
import {currentMeterType} from '@/lib/meter-registry';

import type { ReactNode } from 'react';
import { fmtTimeManila, formatShortDayDate } from '@/lib/date';
import { ACTIVITY_BY_ID, ACTIVITY_TYPES, canEditActivity, type DailyActivityRow } from '@/lib/activity-types';
import { canVerifyActivityRow } from '@/lib/sample-logs';
import ActivityStatusChips, { type ActivityStatusFilter } from '@/components/activities/ActivityStatusChips';
import { Badge, EmptyState } from '@/components/ui';
import type { MonArea, MonOp } from './monitor-types';

type Props = {
  date: string;
  role: string;
  userId: string;
  operatorId?: string | null;
  isAdmin: boolean;
  canLogActivity: boolean;
  canLogSampleActivity?: boolean;
  canVerifyActivity: boolean;
  stationAreas: MonArea[];
  operators: MonOp[];
  areaBy: Map<string, MonArea>;
  opBy: Map<string, MonOp>;
  filterStatus: ActivityStatusFilter;
  onChangeFilterStatus: (next: ActivityStatusFilter) => void;
  filterAreaId: string;
  onChangeFilterArea: (next: string) => void;
  filterType: string;
  onChangeFilterType: (next: string) => void;
  filterOpId: string;
  onChangeFilterOp: (next: string) => void;
  flaggedCount: number;
  revisedCount: number;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  activityView: 'list' | 'cards';
  onChangeActivityView: (next: 'list' | 'cards') => void;
  filteredActivities: DailyActivityRow[];
  verifiableFiltered: DailyActivityRow[];
  selectedVerifiableRows: DailyActivityRow[];
  selectedIdSet: Set<string>;
  selectedActivityId: string | null;
  openFollowUpByActId?: Map<string, number>;
  focusedRowIdx: number;
  bulkVerifying: boolean;
  onSetSelectedIds: (next: string[] | ((prev: string[]) => string[])) => void;
  onReviewSelected?: () => void;
  onBulkVerifySelected: () => void;
  onVerifyActivity: (act: DailyActivityRow) => void;
  onSelectActivity: (id: string) => void;
  onFixFlagged: (act: DailyActivityRow) => void;
  getRowTouchHandlers: (act: DailyActivityRow, rowIdx: number, canSwipeVerify: boolean) => Record<string, unknown>;
  renderFeedCard: (act: DailyActivityRow) => ReactNode;
};

export default function ActivityFeedList(p: Props) {
  return (
    <>
      <div className="card card-pad-sm activity-filter-bar mobile-toolbar-compact" role="region" aria-label="Filter activity logs">
        <ActivityStatusChips value={p.filterStatus} onChange={p.onChangeFilterStatus} counts={{ flagged: p.flaggedCount, revised: p.revisedCount }} />

        <div className="activity-select-chips">
          <div className={`filter-chip-select${p.filterAreaId ? ' is-active' : ''}`}>
            <select
              aria-label="Filter by station or area"
              value={p.filterAreaId}
              onChange={(e) => p.onChangeFilterArea(e.target.value)}
            >
              <option value="">Site: All</option>
              {p.stationAreas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code}{a.name ? ` · ${a.name}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className={`filter-chip-select${p.filterType ? ' is-active' : ''}`}>
            <select
              aria-label="Filter by activity type"
              value={p.filterType}
              onChange={(e) => p.onChangeFilterType(e.target.value)}
            >
              <option value="">Type: All</option>
              {ACTIVITY_TYPES.filter(t=>currentMeterType(t.id)===t.id).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.shortLabel ?? t.label}
                </option>
              ))}
            </select>
          </div>

          {p.canVerifyActivity && (
            <div className={`filter-chip-select${p.filterOpId ? ' is-active' : ''}`}>
              <select
                aria-label="Filter by operator"
                value={p.filterOpId}
                onChange={(e) => p.onChangeFilterOp(e.target.value)}
              >
                <option value="">Crew: All</option>
                {p.operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.full_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {p.hasActiveFilters && (
            <button type="button" className="filter-chip is-reset" onClick={p.onResetFilters}>
              Reset
            </button>
          )}
        </div>

        <div className="row-xs u-margin-left-auto" role="group" aria-label="Activity feed layout">
          <button
            type="button"
            className={`btn btn-xs${p.activityView === 'list' ? ' btn-primary' : ''}`}
            aria-pressed={p.activityView === 'list'}
            onClick={() => p.onChangeActivityView('list')}
          >
            List
          </button>
          <button
            type="button"
            className={`btn btn-xs${p.activityView === 'cards' ? ' btn-primary' : ''}`}
            aria-pressed={p.activityView === 'cards'}
            onClick={() => p.onChangeActivityView('cards')}
          >
            Cards
          </button>
        </div>
      </div>

      {p.filteredActivities.length === 0 ? (
        <EmptyState
          compact
          title={
            p.hasActiveFilters
              ? `No activities for ${formatShortDayDate(p.date)} match the active filters.`
              : `No field activities for ${formatShortDayDate(p.date)}.`
          }
          action={
            p.hasActiveFilters ? (
              <button type="button" className="btn-link" onClick={p.onResetFilters}>
                Reset filters
              </button>
            ) : undefined
          }
        />
      ) : p.activityView === 'list' ? (
        <div className="stack-xs">
          {p.selectedVerifiableRows.length > 0 && (
            <div className="activity-bulk-bar" role="region" aria-label="Bulk verification actions">
              <span className="text-sm font-bold tabular-nums">
                {p.selectedVerifiableRows.length} selected for verification
              </span>
              <div className="row-xs">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={p.bulkVerifying}
                  onClick={() => p.onSetSelectedIds([])}
                >
                  Clear
                </button>
                {p.onReviewSelected && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={p.bulkVerifying}
                    onClick={p.onReviewSelected}
                  >
                    Review Selected ({p.selectedVerifiableRows.length})
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={p.bulkVerifying}
                  onClick={p.onBulkVerifySelected}
                >
                  {p.bulkVerifying ? 'Verifying…' : `Verify Selected (${p.selectedVerifiableRows.length})`}
                </button>
              </div>
            </div>
          )}

          <div className="card activity-list">
            <div className={`activity-list-header${p.canVerifyActivity ? ' has-select' : ''}`}>
              {p.canVerifyActivity && (
                <input
                  type="checkbox"
                  aria-label="Select all verifiable logs"
                  checked={p.verifiableFiltered.length > 0 && p.selectedVerifiableRows.length === p.verifiableFiltered.length}
                  disabled={p.verifiableFiltered.length === 0}
                  onChange={(e) =>
                    p.onSetSelectedIds(e.target.checked ? p.verifiableFiltered.map((a) => a.id) : [])
                  }
                />
              )}
              <span>Time</span>
              <span>Activity</span>
              <span>Site</span>
              <span>Lead</span>
              <span>Status</span>
              <span className="u-text-align-right">Actions</span>
            </div>
            {p.filteredActivities.map((act, rowIdx) => {
              const def = ACTIVITY_BY_ID[act.activity_type];
              const area = act.area_code_id ? p.areaBy.get(act.area_code_id) : undefined;
              const leadName = act.lead_operator_id ? p.opBy.get(act.lead_operator_id)?.full_name : undefined;
              const crewCount = (act.crew_operator_ids ?? []).filter((id) => p.opBy.has(id)).length;
              const statusTone = act.status === 'verified' ? 'ok' : act.status === 'flagged' ? 'danger' : 'info';
              const isResubmitted = act.status === 'submitted' && Boolean(act.review_note);
              const isSelected = p.selectedActivityId === act.id;
              const isFocused = p.focusedRowIdx === rowIdx;
              const canBulkCheck = canVerifyActivityRow(act, p.canVerifyActivity, p.userId, { isAdmin: p.isAdmin, operatorId: p.operatorId });
              const isChecked = canBulkCheck && p.selectedIdSet.has(act.id);
              const siteLabel = `${area ? area.code : 'Unassigned'}${act.site_or_well ? ` — ${act.site_or_well}` : ''}`;
              return (
                <div key={act.id} className="activity-swipe-wrap">
                  {canBulkCheck && (
                    <div className="activity-swipe-reveal" aria-hidden="true">
                      ✓ Verify
                    </div>
                  )}
                  <div
                    className={`activity-list-row${p.canVerifyActivity ? ' has-select' : ''}${isSelected ? ' is-selected' : ''}${isFocused ? ' is-focused' : ''}`}
                    {...p.getRowTouchHandlers(act, rowIdx, canBulkCheck)}
                  >
                    {p.canVerifyActivity && (
                      <span className="activity-list-select" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${def?.label ?? act.activity_type} at ${siteLabel}`}
                          checked={isChecked}
                          disabled={!canBulkCheck}
                          onChange={(e) => {
                            p.onSetSelectedIds((prev) =>
                              e.target.checked
                                ? prev.includes(act.id)
                                  ? prev
                                  : [...prev, act.id]
                                : prev.filter((id) => id !== act.id),
                            );
                          }}
                        />
                      </span>
                    )}
                    <span className="activity-list-time">{fmtTimeManila(act.completed_at ?? act.created_at)}</span>
                    <span className="activity-list-type">
                      <span
                        className="activity-list-dot"
                        aria-hidden="true"
                        style={{ background: def?.color ?? 'var(--primary)' }}
                      />
                      <span className="truncate">{def?.label ?? act.activity_type}</span>
                    </span>
                    <span className="activity-list-site" title={siteLabel}>{siteLabel}</span>
                    <span className="activity-list-lead">
                      {leadName ?? 'Unspecified'}{crewCount > 0 ? ` +${crewCount}` : ''}
                    </span>
                    <span className="row-xs">
                      {isResubmitted && <Badge size="sm" tone="warn">Revised</Badge>}
                      {(p.openFollowUpByActId?.get(act.id) ?? 0) > 0 && (
                        <Badge size="sm" tone="warn">Follow-up Pending</Badge>
                      )}
                      <Badge size="sm" tone={statusTone}>
                        {act.status.charAt(0).toUpperCase() + act.status.slice(1)}
                      </Badge>
                    </span>
                    <span className="activity-list-actions" onClick={(e) => e.stopPropagation()}>
                      {canBulkCheck && (
                        <button
                          type="button"
                          className="btn btn-xs btn-outline-verify"
                          onClick={() => p.onVerifyActivity(act)}
                        >
                          Verify
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => p.onSelectActivity(act.id)}
                      >
                        Details
                      </button>
                    </span>
                  </div>
                  {act.status === 'flagged' && act.review_note && (
                    <div className="activity-flag-note-row">
                      <span>
                        <b>Supervisor Note:</b> {act.review_note}
                      </span>
                      {canEditActivity(act, p.userId, p.isAdmin, p.operatorId) && (
                        <button
                          type="button"
                          className="btn btn-xs btn-primary"
                          onClick={() => p.onFixFlagged(act)}
                        >
                          Fix &amp; Resubmit
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="desktop-only text-muted-xs" style={{ paddingLeft: 4 }}>
            J/K move · Enter open{p.canVerifyActivity ? ' · V verify · X select' : ''}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: 12 }}>
          {p.filteredActivities.map((act) => p.renderFeedCard(act))}
        </div>
      )}

      {!p.canLogActivity && (
        <div className="text-secondary-xs monitor-role-footnote">
          Real activity submission is restricted to <b>operator</b> and <b>admin</b> logins.
          {p.canLogSampleActivity ? ' As department head, you can log 24h auto-expiring sample activities via + Log Sample.' : ` Your role (${p.role}) has monitoring${p.canVerifyActivity ? ' & verification' : ''} access.`}
        </div>
      )}
    </>
  );
}
