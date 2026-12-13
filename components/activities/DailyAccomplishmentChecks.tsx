'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { formatShortDayDate } from '@/lib/date';
import {
  formatComplianceStatusLabel,
  type AccomplishmentComplianceStatus,
  type DailyAccomplishmentCheckItem,
  type DailyComplianceSummary,
} from '@/lib/accomplishment-compliance';
import { sendAccomplishmentNudge } from '@/lib/notifications-api';

export type DailyCheckFilter = 'all' | 'needs_action' | 'pending' | 'checked';

export interface DailyAccomplishmentChecksProps {
  date: string;
  items: DailyAccomplishmentCheckItem[];
  summary: DailyComplianceSummary;
  filterOpId: string;
  onToggleFilterOp: (opId: string) => void;
}

function statusClassSuffix(status: AccomplishmentComplianceStatus): string {
  switch (status) {
    case 'checked':
      return 'is-checked';
    case 'submitted':
      return 'is-submitted';
    case 'returned':
      return 'is-returned';
    case 'draft':
      return 'is-draft';
    case 'missing_overdue':
      return 'is-missing';
    case 'in_grace':
      return 'is-grace';
  }
}

/**
 * Daily supervisor compliance panel on Operations Monitor showing every employee with real
 * Lead/Logger activity logs on the selected date, their BPEMS-F-002 status, direct report link,
 * and manual Nudge action for missing, draft, or returned reports.
 */
export default function DailyAccomplishmentChecks({
  date,
  items,
  summary,
  filterOpId,
  onToggleFilterOp,
}: DailyAccomplishmentChecksProps) {
  const [filter, setFilter] = useState<DailyCheckFilter>('all');
  const [collapsed, setCollapsed] = useState<boolean>(
    summary.needsAction === 0 && summary.pendingReview === 0 && summary.total > 0,
  );
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const [nudgedKeys, setNudgedKeys] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ isError: boolean; text: string } | null>(null);

  const visibleItems = useMemo(() => {
    if (filter === 'needs_action') {
      return items.filter(
        (i) => i.status === 'missing_overdue' || i.status === 'draft' || i.status === 'returned',
      );
    }
    if (filter === 'pending') {
      return items.filter((i) => i.status === 'submitted');
    }
    if (filter === 'checked') {
      return items.filter((i) => i.status === 'checked');
    }
    return items;
  }, [items, filter]);

  async function handleNudge(item: DailyAccomplishmentCheckItem) {
    if (!item.userId || sendingKey) return;
    setSendingKey(item.key);
    setFeedback(null);
    const res = await sendAccomplishmentNudge({
      targetUserId: item.userId,
      reportDate: item.date,
      shiftTypeId: item.shiftId,
    });
    setSendingKey(null);
    if (res.ok) {
      setNudgedKeys((prev) => ({ ...prev, [item.key]: true }));
      setFeedback({ isError: false, text: `Reminder sent to ${item.name} for ${formatShortDayDate(item.date)}.` });
    } else if (res.reason === 'cooldown') {
      setNudgedKeys((prev) => ({ ...prev, [item.key]: true }));
      setFeedback({ isError: false, text: res.error ?? `${item.name} was already reminded recently.` });
    } else {
      setFeedback({ isError: true, text: res.error ?? 'Could not send reminder.' });
    }
  }

  return (
    <section className="card acc-checks-card" aria-label="Daily accomplishment report checks">
      <div className={`acc-checks-header${collapsed ? ' is-collapsed' : ''}`}>
        <div className="acc-checks-title-group">
          <strong className="section-eyebrow">
            Accomplishment Checks ({formatShortDayDate(date)})
          </strong>
          <div className="acc-checks-meta tabular-nums">
            {summary.total === 0 ? (
              <span>No real Lead/Logger activity logs yet</span>
            ) : (
              <>
                <span>{summary.checked} checked</span>
                <span aria-hidden="true">·</span>
                <span>{summary.pendingReview} pending review</span>
                {summary.returned > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{summary.returned} returned</span>
                  </>
                )}
                {summary.missingOverdue + summary.draft > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{summary.missingOverdue + summary.draft} missing/draft</span>
                  </>
                )}
                {summary.inGrace > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{summary.inGrace} in grace</span>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {summary.total > 0 && (
          <div className="acc-checks-controls">
            {!collapsed && (
              <div className="acc-filter-group" role="group" aria-label="Filter accomplishment checks">
                <button
                  type="button"
                  className={`acc-filter-btn${filter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  All ({summary.total})
                </button>
                <button
                  type="button"
                  className={`acc-filter-btn${filter === 'needs_action' ? ' is-active' : ''}`}
                  onClick={() => setFilter('needs_action')}
                >
                  Needs Action ({summary.needsAction})
                </button>
                <button
                  type="button"
                  className={`acc-filter-btn${filter === 'pending' ? ' is-active' : ''}`}
                  onClick={() => setFilter('pending')}
                >
                  Unapproved ({summary.pendingReview})
                </button>
                <button
                  type="button"
                  className={`acc-filter-btn${filter === 'checked' ? ' is-active' : ''}`}
                  onClick={() => setFilter('checked')}
                >
                  Checked ({summary.checked})
                </button>
              </div>
            )}
            <button
              type="button"
              className="btn btn-xs u-flex-shrink-0"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((prev) => !prev)}
            >
              {collapsed ? 'Show' : 'Hide'}
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role={feedback.isError ? 'alert' : 'status'}
          className={`acc-feedback-banner${feedback.isError ? ' is-err' : ''}`}
        >
          {feedback.text}
        </div>
      )}

      {!collapsed && summary.total > 0 && (
        <div className="acc-checks-list">
          {visibleItems.length === 0 ? (
            <div className="text-secondary-xs u-padding-20px text-center">
              No employees match this filter for {formatShortDayDate(date)}.
            </div>
          ) : (
            visibleItems.map((item) => {
              const isNudged = Boolean(nudgedKeys[item.key]);
              const isSending = sendingKey === item.key;
              const statusCls = statusClassSuffix(item.status);
              const statusLabel = formatComplianceStatusLabel(item.status);
              const isFiltered = Boolean(item.operatorId && filterOpId === item.operatorId);
              return (
                <div key={item.key} className="acc-check-row">
                  <div className="acc-check-person">
                    {item.operatorId ? (
                      <button
                        type="button"
                        className="acc-person-btn"
                        aria-pressed={isFiltered}
                        onClick={() => onToggleFilterOp(isFiltered ? '' : item.operatorId!)}
                        title={isFiltered ? 'Clear operator feed filter' : `Filter feed by ${item.name}`}
                      >
                        {item.name}
                      </button>
                    ) : (
                      <span className="font-bold u-font-size-13px">{item.name}</span>
                    )}
                    <span className="acc-check-submeta tabular-nums">
                      {item.shiftCode ? `${item.shiftCode} · ` : ''}
                      {item.logCount} {item.logCount === 1 ? 'log' : 'logs'}
                    </span>
                  </div>

                  <div>
                    {item.reportHref ? (
                      <Link
                        href={item.reportHref}
                        className={`acc-status-tag ${statusCls}`}
                        title={
                          item.status === 'returned' && item.headRemarks
                            ? `Returned: ${item.headRemarks} — click to open report`
                            : `Open ${item.name}'s accomplishment report`
                        }
                      >
                        {statusLabel} ↗
                      </Link>
                    ) : (
                      <span
                        className={`acc-status-tag ${statusCls}`}
                        title={
                          item.status === 'in_grace'
                            ? 'Within 90-minute post-shift grace window'
                            : item.status === 'draft'
                              ? 'Draft saved but not yet submitted'
                              : 'Past 90-minute post-shift grace window with no submitted report'
                        }
                      >
                        {statusLabel}
                      </span>
                    )}
                  </div>

                  <div className="acc-check-actions">
                    {item.reportHref && item.status === 'submitted' && (
                      <Link href={item.reportHref} className="btn btn-xs u-white-space-nowrap">
                        Review
                      </Link>
                    )}
                    {item.canNudge && (
                      isNudged ? (
                        <span className="acc-nudged-label">Nudged</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-xs u-white-space-nowrap"
                          disabled={isSending || sendingKey !== null}
                          aria-label={`Nudge ${item.name} for ${item.date}`}
                          onClick={() => void handleNudge(item)}
                        >
                          {isSending ? 'Sending…' : 'Nudge'}
                        </button>
                      )
                    )}
                  </div>

                  {item.status === 'returned' && item.headRemarks && (
                    <div className="acc-check-remark">Return note: {item.headRemarks}</div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
