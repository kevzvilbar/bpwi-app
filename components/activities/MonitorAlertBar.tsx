'use client';

import { otherDayLabel } from '@/lib/activity-review-queue';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { fetchSampleCleanupHealth } from '@/lib/browser/activity-ops-api';
import { formatManila, formatShortDayDate } from '@/lib/date';
import {
  facilitiesNeedingAttention,
  formatElapsed,
  type FacilityPowerState,
  type FacilityStatus,
} from '@/lib/facility-outage';
import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';
import { formatAttemptDurationLabel, type JobOrderAttemptSummary } from '@/lib/job-order-attempts';
import type { ActivityResolvedReview } from '@/lib/activity-report-parameters';
import { describeSampleCleanupHealth } from '@/lib/sample-logs';
import type { SetupIssue } from '@/lib/setup-health';

const STATE_LABEL: Record<FacilityPowerState, string> = {
  shutdown: 'Ongoing shutdown',
  on_genset: 'Online · genset',
  on_grid: 'Online · grid',
  restored: 'Restored',
};

type AlertTone = 'danger' | 'warn' | 'info';

interface MonitorAlertItem {
  id: string;
  tone: AlertTone;
  priority: number;
  summary: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  details?: ReactNode;
}

export interface MonitorAlertBarProps {
  isAdmin: boolean;
  showSetupHealth: boolean;
  schemaWarning: string;
  loadWarning?: string;
  showPaviaDue: boolean;
  canLogPavia: boolean;
  paviaLogHref?: string;
  today: string;
  onDismissPavia: () => void;
  onRestore?: (facility: FacilityStatus) => void;
  facilityStatuses: readonly FacilityStatus[];
  myFlagged: readonly DailyActivityRow[];
  firstFlaggedReviewer: ActivityResolvedReview | null;
  onFixFlagged: (act: DailyActivityRow) => void;
  onShowFlagged: () => void;
  /** Resubmitted logs (fixed after a flag) waiting for this reviewer to re-check, across the review window. */
  revisedToReview?: readonly DailyActivityRow[];
  /** Day currently on screen, so the bar can say when a log is from another day. */
  currentDate?: string;
  onShowRevised?: () => void;
  stillDownJobOrders?: readonly JobOrderAttemptSummary[];
  onOpenJobOrders?: () => void;
}

/**
 * Collapses operational, health, facility outage, Pavia meter, and flagged-log alerts
 * into a single compact one-line bar that expands on demand so the activity feed stays above the fold.
 */
export default function MonitorAlertBar({
  isAdmin,
  showSetupHealth,
  schemaWarning,
  loadWarning,
  showPaviaDue,
  canLogPavia,
  paviaLogHref = '/pavia-plant?log=1',
  today,
  onDismissPavia,
  facilityStatuses, onRestore,
  myFlagged,
  firstFlaggedReviewer,
  onFixFlagged,
  onShowFlagged,
  revisedToReview = [],
  currentDate,
  onShowRevised,
  stillDownJobOrders = [],
  onOpenJobOrders,
}: MonitorAlertBarProps) {
  const [setupIssues, setSetupIssues] = useState<SetupIssue[]>([]);
  const [cleanupMsg, setCleanupMsg] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (!isAdmin || !showSetupHealth) return;
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/admin/setup-health', { cache: 'no-store' });
        if (!active || !res.ok) return;
        const body = (await res.json()) as { issues?: SetupIssue[] };
        if (active && Array.isArray(body.issues)) setSetupIssues(body.issues);
      } catch {
        /* offline or transient failure: stay silent */
      }
    })();
    return () => {
      active = false;
    };
  }, [isAdmin, showSetupHealth]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void (async () => {
      const data = await fetchSampleCleanupHealth();
      if (!active || !data) return;
      setCleanupMsg(describeSampleCleanupHealth(data));
    })();
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const attentionFacilities = useMemo(
    () => facilitiesNeedingAttention(facilityStatuses),
    [facilityStatuses],
  );

  useEffect(() => {
    if (attentionFacilities.length === 0) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [attentionFacilities.length]);

  const items: MonitorAlertItem[] = [];

  if (myFlagged.length > 0) {
    const first = myFlagged[0];
    const firstLabel = ACTIVITY_BY_ID[first.activity_type]?.label ?? first.activity_type;
    items.push({
      id: 'flagged-logs',
      tone: 'danger',
      priority: 1,
      summary:
        myFlagged.length === 1 ? (
          <span>
            <b>
              Flagged log{firstFlaggedReviewer ? ` (${firstFlaggedReviewer.name})` : ''}:
            </b>{' '}
            {firstLabel}
            {first.site_or_well ? ` — ${first.site_or_well}` : ''}
            {otherDayLabel(first.activity_date, currentDate) ? ` (${otherDayLabel(first.activity_date, currentDate)})` : ''}
            {first.review_note ? ` · "${first.review_note}"` : ' — needs correction.'}
          </span>
        ) : (
          <span>
            <b>{myFlagged.length} flagged logs need correction.</b>
            {otherDayLabel(first.activity_date, currentDate) ? ` Oldest is from ${otherDayLabel(first.activity_date, currentDate)}.` : ''}
            {first.review_note ? ` Oldest note: "${first.review_note}"` : ''}
          </span>
        ),
      action:
        myFlagged.length === 1 ? (
          <button
            type="button"
            className="btn btn-xs btn-primary"
            onClick={() => onFixFlagged(first)}
          >
            Fix &amp; Resubmit
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-xs btn-primary"
            onClick={onShowFlagged}
          >
            Show Flagged ({myFlagged.length})
          </button>
        ),
    });
  }

  if (revisedToReview.length > 0) {
    const firstRevised = revisedToReview[0];
    const day = otherDayLabel(firstRevised.activity_date, currentDate);
    items.push({
      id: 'revised-logs',
      tone: 'warn',
      priority: 1.5,
      summary: (
        <span>
          <b>{revisedToReview.length} corrected log{revisedToReview.length === 1 ? '' : 's'} waiting for your re-check.</b>
          {day ? ` Oldest is from ${day}.` : ''}
        </span>
      ),
      action: onShowRevised ? (
        <button type="button" className="btn btn-xs btn-primary" onClick={onShowRevised}>
          Review ({revisedToReview.length})
        </button>
      ) : undefined,
    });
  }

  if (attentionFacilities.length > 0) {
    const downCount = attentionFacilities.filter((s) => s.state === 'shutdown').length;
    const gensetCount = attentionFacilities.length - downCount;
    const leadSite = attentionFacilities[0].site;
    const summaryText =
      downCount > 0
        ? `${downCount} facility shut down (${leadSite}${attentionFacilities.length > 1 ? ` +${attentionFacilities.length - 1}` : ''})`
        : `${gensetCount} on genset (${leadSite}${attentionFacilities.length > 1 ? ` +${attentionFacilities.length - 1}` : ''})`;
    items.push({
      id: 'facility-status',
      tone: downCount > 0 ? 'danger' : 'warn',
      priority: downCount > 0 ? 2 : 3,
      summary: (
        <span>
          <b>Facility status:</b> {summaryText}
        </span>
      ),
      details: (
        <ul className="facility-status-list">
          {attentionFacilities.map((s) => (
            <li key={s.site} className={`facility-status-row is-${s.state}`}>
              <span className="facility-status-site">{s.site}</span>
              <span className="facility-status-state">{STATE_LABEL[s.state]}</span>
              <span className="facility-status-cause">{s.cause}</span>
              <span className="facility-status-since">
                since {formatManila(s.since)}
                {now !== null ? ` · ${formatElapsed(s.since, now)}` : ''}
              </span>
              {onRestore && s.state === 'shutdown' && <button type="button" className="btn btn-sm" onClick={() => onRestore(s)}>Log restoration</button>}
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (stillDownJobOrders.length > 0) {
    items.push({
      id: 'still-down-jo',
      tone: 'danger',
      priority: 1,
      summary: (
        <span>
          <b>Equipment still down:</b> {stillDownJobOrders.length} open repair task
          {stillDownJobOrders.length === 1 ? '' : 's'} remain unresolved (temporary workaround active).
        </span>
      ),
      action: onOpenJobOrders ? (
        <button type="button" className="btn btn-primary btn-xs" onClick={onOpenJobOrders}>
          Open Job Orders
        </button>
      ) : undefined,
      details: (
        <ul className="monitor-alert-sublist">
          {stillDownJobOrders.map((item) => {
            const dur = formatAttemptDurationLabel(item.totalMinutes);
            return (
              <li key={item.jo.id}>
                <b>{item.jo.jo_number}</b> — {item.latestEquipmentName ?? item.jo.title}
                {item.jo.site_or_well ? ` (${item.jo.site_or_well})` : ''} · {item.attemptCount} attempt
                {item.attemptCount === 1 ? '' : 's'}
                {dur ? ` (${dur})` : ''}
              </li>
            );
          })}
        </ul>
      ),
    });
  }

  if (showSetupHealth && setupIssues.length > 0) {
    const hasError = setupIssues.some((i) => i.severity === 'error');
    items.push({
      id: 'setup-health',
      tone: hasError ? 'danger' : 'warn',
      priority: hasError ? 2 : 4,
      summary: (
        <span>
          <b>Setup needs attention:</b> {setupIssues[0].message}
          {setupIssues.length > 1 ? ` (+${setupIssues.length - 1} more)` : ''}
        </span>
      ),
      onDismiss: () => setSetupIssues([]),
      details:
        setupIssues.length > 1 ? (
          <ul className="monitor-alert-sublist">
            {setupIssues.map((i) => (
              <li key={`${i.area}:${i.message}`}>{i.message}</li>
            ))}
          </ul>
        ) : undefined,
    });
  }

  // Not dismissible: the screen stays incomplete until a reload succeeds.
  if (loadWarning) {
    items.push({
      id: 'load-warning',
      tone: 'danger',
      priority: 0,
      summary: (
        <span>
          <b>Data missing:</b> {loadWarning}
        </span>
      ),
    });
  }

  if (schemaWarning) {
    items.push({
      id: 'schema-warning',
      tone: 'warn',
      priority: 5,
      summary: (
        <span>
          <b>Setup Notice:</b> {schemaWarning}
        </span>
      ),
    });
  }

  if (cleanupMsg) {
    items.push({
      id: 'sample-cleanup',
      tone: 'warn',
      priority: 6,
      summary: (
        <span>
          <b>Sample cleanup:</b> {cleanupMsg}
        </span>
      ),
      onDismiss: () => setCleanupMsg(null),
    });
  }

  if (showPaviaDue) {
    items.push({
      id: 'pavia-due',
      tone: 'warn',
      priority: 7,
      summary: (
        <span>
          <strong className="desktop-only">Pavia Plant Meter Reading Due ({formatShortDayDate(today)}): </strong>
          <strong className="mobile-inline-only">Pavia meter due ({formatShortDayDate(today)}) </strong>
          <span className="desktop-only">Not logged today yet.</span>
        </span>
      ),
      action: canLogPavia ? (
        <Link href={paviaLogHref} className="btn btn-primary btn-xs">
          Log<span className="desktop-only"> meters</span>
        </Link>
      ) : undefined,
      onDismiss: onDismissPavia,
    });
  }

  items.sort((a, b) => a.priority - b.priority);

  if (items.length === 0) return null;

  const primary = items[0];
  const extraCount = items.length - 1;
  const hasExpandableContent = extraCount > 0 || Boolean(primary.details);
  const barTone: AlertTone = items.some((i) => i.tone === 'danger') ? 'danger' : primary.tone;

  return (
    <section
      aria-label="Operations alerts"
      className={`monitor-alert-bar is-${barTone}${expanded ? ' is-expanded' : ''}`}
      role={barTone === 'danger' ? 'alert' : 'status'}
    >
      <div className="monitor-alert-line">
        <span className="monitor-alert-dot" aria-hidden="true" />
        <div className="monitor-alert-summary">{primary.summary}</div>
        <div className="monitor-alert-actions">
          {primary.action}
          {hasExpandableContent && (
            <button
              type="button"
              className="btn btn-xs monitor-alert-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? 'Hide' : extraCount > 0 ? `+${extraCount} more` : 'Details'}
            </button>
          )}
          {!hasExpandableContent && primary.onDismiss && (
            <button
              type="button"
              className="alert-dismiss monitor-alert-dismiss"
              aria-label="Dismiss alert"
              onClick={primary.onDismiss}
            >
              ×
            </button>
          )}
        </div>
      </div>

      {expanded && hasExpandableContent && (
        <div className="monitor-alert-drawer">
          {primary.details && <div className="monitor-alert-drawer-detail">{primary.details}</div>}
          {items.slice(1).map((item) => (
            <div key={item.id} className={`monitor-alert-item is-${item.tone}`}>
              <div className="monitor-alert-item-head">
                <div className="monitor-alert-item-text">{item.summary}</div>
                <div className="monitor-alert-actions">
                  {item.action}
                  {item.onDismiss && (
                    <button
                      type="button"
                      className="alert-dismiss monitor-alert-dismiss"
                      aria-label="Dismiss alert"
                      onClick={item.onDismiss}
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
              {item.details && <div className="monitor-alert-drawer-detail">{item.details}</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
