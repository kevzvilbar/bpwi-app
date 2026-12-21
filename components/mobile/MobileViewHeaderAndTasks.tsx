'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import PaviaShiftHistory from '@/components/pavia-plant/PaviaShiftHistory';
import type { LinkedPmTask } from '@/components/ActivityLoggerModal';
import type { MobileOp } from '@/components/MobileActivitiesAndSchedule';
import type { MobileTask } from '@/components/MobileTaskCard';
import MobileFlaggedBanner from '@/components/activities/MobileFlaggedBanner';
import type { DailyActivityRow } from '@/lib/activity-types';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import { formatShortDayDate } from '@/lib/date';
import { AlertBanner, Badge, SegmentedTabs } from '@/components/ui';

function FieldShiftHistory({ today }: { today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="card shift-fold" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Pavia · Filters &amp; last maintenance</summary>
      {open && <PaviaShiftHistory today={today} />}
      <Link className="btn" href="/pavia-plant">Open Pavia Plant</Link>
    </details>
  );
}

export interface MobileUndoToastState {
  task: MobileTask;
  prevStatus: MobileTask['status'];
  prevCompletedAt: string | null;
  prevCompletedByIds: string[];
  prevRemarks: string | null;
}

export interface MobileSyncStatus {
  online: boolean;
  snapshotDate: string;
  savedLabel: string;
  refreshing: boolean;
  syncError?: string;
  onRefresh: () => void;
}

export interface MobileViewHeaderAndTasksProps {
  date: string;
  today: string;
  liveToday: string;
  isStaleOfflineDate: boolean;
  orgId?: string;
  role: string;
  operatorId: string | null;
  canClosePm: boolean;
  canLogActivity?: boolean;
  canLogSampleActivity?: boolean;
  canVerifyActivity?: boolean;
  paviaTodayReadingLogged?: boolean | null;
  syncStatus?: MobileSyncStatus;
  myGreeting: string;
  myShiftLabel: string;
  myIsOff: boolean;
  myStandby?: string;
  myOpenCount: number;
  myLogsCount: number;
  tab: 'tasks' | 'activities' | 'schedule';
  onTabChange: (next: 'tasks' | 'activities' | 'schedule') => void;
  taskFilter: 'open' | 'done' | 'all';
  onTaskFilterChange: (next: 'open' | 'done' | 'all') => void;
  showFieldTools: boolean;
  onToggleFieldTools: () => void;
  showFieldQuickBar: boolean;
  search: string;
  onSearchChange: (val: string) => void;
  selectedOp: string;
  onSelectedOpChange: (val: string) => void;
  operators: MobileOp[];
  profiles?: ActivityProfileLookup[];
  msg: string;
  myFlagged: DailyActivityRow[];
  onFixFlagged: (act: DailyActivityRow) => void;
  delayedTasks: MobileTask[];
  upcomingTasks: MobileTask[];
  completedTasks: MobileTask[];
  dueTodayCount: number;
  scopedActivitiesCount: number;
  nextUpTask: MobileTask | null;
  remainingMobileTasks: MobileTask[];
  renderTaskCard: (t: MobileTask) => ReactNode;
  onOpenNewLog: () => void;
  onOpenLinkedLog: (linked: LinkedPmTask) => void;
  onCompleteNextTask: (task: MobileTask) => void;
  undoToast: MobileUndoToastState | null;
  onUndoTask: (toast: MobileUndoToastState) => void;
  onDismissUndo: () => void;
}

export function MobileViewHeaderAndTasks(p: MobileViewHeaderAndTasksProps) {
  const kanbanColumns = [
    { ariaLabel: 'Delayed tasks', title: 'Delayed / Overdue', titleColor: 'var(--danger)', tone: 'danger' as const, items: p.delayedTasks, emptyText: 'No delayed tasks.' },
    { ariaLabel: 'Upcoming tasks', title: 'Today & Upcoming', titleColor: 'var(--accent)', tone: 'info' as const, items: p.upcomingTasks, emptyText: 'No upcoming tasks.' },
    { ariaLabel: 'Completed tasks', title: 'Completed', titleColor: 'var(--ok-fg)', tone: 'ok' as const, items: p.completedTasks, emptyText: 'No completed tasks in this window.' },
  ];

  return (
    <>
      {p.isStaleOfflineDate && (
        <AlertBanner tone="warn">
          Showing cached schedule from {formatShortDayDate(p.date)}. New logs will be dated {formatShortDayDate(p.liveToday)} (today); reconnect to refresh today&apos;s roster and PM tasks.
        </AlertBanner>
      )}

      <div className="card card-pad-sm row-between-wrap mobile-toolbar-compact u-gap-8px">
        <div className="row-wrap u-align-items-center-gap-8px">
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>{p.myGreeting}</span>
          <Badge tone={p.myIsOff && !p.myStandby ? 'neutral' : 'info'} size="sm">{p.myShiftLabel}</Badge>
        </div>
        <div className="row-xs u-gap-6px">
          {p.syncStatus?.online && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={p.syncStatus.refreshing}
              aria-label="Refresh field data"
              title="Refresh field data"
              onClick={p.syncStatus.onRefresh}
            >
              {p.syncStatus.refreshing ? (
                '…'
              ) : (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
              )}
            </button>
          )}
          {(p.canLogActivity || p.canLogSampleActivity) && p.orgId && (
            <button
              type="button"
              className={`btn btn-primary btn-sm font-bold${p.tab === 'tasks' && p.nextUpTask && p.taskFilter !== 'done' ? ' covered-by-next-task' : ''}`}
              onClick={p.onOpenNewLog}
            >
              {p.canLogActivity ? (
                <>+ Log<span className="desktop-only"> Activity</span></>
              ) : (
                <>+ Log<span className="desktop-only"> Sample</span></>
              )}
            </button>
          )}
        </div>
      </div>

      {p.tab === 'tasks' && p.nextUpTask && p.taskFilter !== 'done' && (
        <div className="mobile-only-block">
          <div className={`card field-next-task-card is-hero${p.nextUpTask.scheduled_date < p.today ? ' is-overdue' : ''}`}>
            <div className="row-between">
              <span className="section-eyebrow">Next task</span>
              <Badge size="sm" tone={p.nextUpTask.scheduled_date < p.today ? 'danger' : 'info'}>
                {p.nextUpTask.scheduled_date < p.today ? 'Overdue' : formatShortDayDate(p.nextUpTask.scheduled_date)}
              </Badge>
            </div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{p.nextUpTask.title}</div>
            {(p.nextUpTask.locations.length > 0 || p.nextUpTask.asset) && (
              <div className="field-next-task-meta">
                {[p.nextUpTask.locations.join(', '), p.nextUpTask.asset].filter(Boolean).join(' · ')}
              </div>
            )}
            {(p.canLogActivity || p.canLogSampleActivity) && p.orgId ? (
              <button
                type="button"
                className="btn btn-hero-light field-thumb-cta"
                onClick={() => {
                  if (!p.nextUpTask) return;
                  p.onOpenLinkedLog({
                    id: p.nextUpTask.id, scheduled_date: p.nextUpTask.scheduled_date,
                    title: p.nextUpTask.title,
                    activity_type: p.nextUpTask.activity_type,
                    locations: p.nextUpTask.locations,
                    asset: p.nextUpTask.asset,
                    assigned_operator_ids: p.nextUpTask.assigned_operator_ids,
                  });
                }}
              >
                Log Activity for Next Task
              </button>
            ) : p.canClosePm ? (
              <button
                type="button"
                className="btn btn-hero-light field-thumb-cta"
                onClick={() => p.nextUpTask && p.onCompleteNextTask(p.nextUpTask)}
              >
                Complete Next Task
              </button>
            ) : null}
          </div>
        </div>
      )}

      {p.syncStatus && (
        <div className="field-summary-status-line" title={`Last updated: ${formatShortDayDate(p.syncStatus.snapshotDate)} · ${p.syncStatus.savedLabel}`}>
          <Badge tone={p.syncStatus.online ? 'ok' : 'warn'} size="sm">
            {p.syncStatus.online ? 'Synced' : 'Offline Snapshot'}
          </Badge>
          <span className="tabular-nums font-bold">
            {p.myOpenCount} open · {p.myLogsCount} logged
          </span>
          {(!p.syncStatus.online || p.syncStatus.syncError) ? (
            <span>
              · Last updated: <b>{formatShortDayDate(p.syncStatus.snapshotDate)}</b> · <b>{p.syncStatus.savedLabel}</b>
              {p.syncStatus.syncError ? <span className="u-color-var-danger"> · {p.syncStatus.syncError}</span> : null}
            </span>
          ) : (
            <span className="sr-only">
              Last updated: {formatShortDayDate(p.syncStatus.snapshotDate)} · {p.syncStatus.savedLabel}
            </span>
          )}
        </div>
      )}
      {!p.syncStatus && (
        <div className="field-summary-status-line">
          <span className="tabular-nums font-bold">{p.myOpenCount} open · {p.myLogsCount} logged</span>
        </div>
      )}

      {p.paviaTodayReadingLogged === false && (p.canLogActivity || p.canVerifyActivity) && (
        <Link href="/pavia-plant?log=1" className="pavia-due-cta" aria-label="Pavia meters due. Log today's meter readings">
          <span className="pavia-due-cta-text">
            <strong>Pavia meters due</strong>
            <span className="text-secondary-xs">Log today&apos;s daily meter readings</span>
          </span>
          <span className="pavia-due-cta-action" aria-hidden="true">
            Log now →
          </span>
        </Link>
      )}

      {p.tab === 'tasks' && p.role === 'operator' && p.canLogActivity && <FieldShiftHistory today={p.liveToday} />}

      <div className="card card-pad-sm stack-xs mobile-toolbar-compact">
        <div className="row-between" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <SegmentedTabs
            ariaLabel="Tasks and field views"
            className="mobile-full-tabs flex-1"
            size="sm"
            value={p.tab}
            onChange={p.onTabChange}
            items={[
              { id: 'tasks', label: `Tasks (${p.delayedTasks.length + p.upcomingTasks.length})` },
              { id: 'activities', label: `Logs (${p.scopedActivitiesCount})` },
              { id: 'schedule', label: 'On Duty' },
            ]}
          />
          <button
            type="button"
            className="btn btn-sm mobile-only-block"
            aria-label={p.showFieldTools ? 'Hide search and quick links' : 'Search and quick links'}
            title={p.showFieldTools ? 'Hide search and quick links' : 'Search & Links'}
            aria-expanded={p.showFieldTools || Boolean(p.search)}
            style={{ minWidth: 44, padding: '0 10px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            onClick={p.onToggleFieldTools}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </button>
        </div>

        <div className={`field-tools-collapsible stack-xs${p.showFieldTools || p.search ? ' is-open' : ''}`}>
          {p.showFieldQuickBar && (
            <div className="field-quick-links">
              <Link href="/reports?tab=my" className="field-quick-pill">My Report</Link>
              <Link href="/activities?tab=job-orders" className="field-quick-pill">Job Orders</Link>
              <Link href="/activities?tab=handovers" className="field-quick-pill">Handover</Link>
            </div>
          )}
          <div className="row-wrap u-gap-6px">
            <input
              type="search"
              className="input"
              aria-label="Search tasks, logs, or operators"
              placeholder="Search site, activity, employee…"
              value={p.search}
              onChange={(e) => p.onSearchChange(e.target.value)}
              style={{ flex: '1 1 160px', minWidth: 0, maxWidth: 280 }}
            />
            {(p.tab === 'tasks' || (p.tab === 'activities' && p.canVerifyActivity)) && (
              <select
                className="input"
                aria-label="Filter by employee"
                title={p.tab === 'tasks' ? 'All employees (incl. substitute coverage)' : 'All employees'}
                value={p.selectedOp}
                onChange={(e) => p.onSelectedOpChange(e.target.value)}
                style={{ flex: '1 1 150px', minWidth: 0, maxWidth: 260 }}
              >
                <option value="">All employees</option>
                {p.operators.map((o) => (
                  <option key={o.id} value={o.id}>{o.full_name}{o.id === p.operatorId ? ' (Me)' : ''}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {p.msg && <AlertBanner tone="danger">{p.msg}</AlertBanner>}

      <MobileFlaggedBanner
        flagged={p.myFlagged}
        profiles={p.profiles}
        currentDate={p.date}
        onFix={p.onFixFlagged}
      />

      {p.tab === 'tasks' && (
        <>
          <div className="row-wrap desktop-only text-xs font-bold tabular-nums">
            <Badge tone={p.delayedTasks.length > 0 ? 'danger' : 'neutral'} size="sm">{p.delayedTasks.length} Delayed</Badge>
            <Badge tone={p.dueTodayCount > 0 ? 'info' : 'neutral'} size="sm">{p.dueTodayCount} Today</Badge>
            <Badge tone="neutral" size="sm">{p.upcomingTasks.length} Upcoming</Badge>
            <Badge tone="ok" size="sm">{p.completedTasks.length} Done</Badge>
          </div>

          {!p.canClosePm && (
            <div className="card card-pad-xs text-secondary-sm">
              {p.role === 'manager'
                ? 'Department heads can close tasks only while an admin has opened an edit window for them.'
                : <>Your role is <b>{p.role}</b> (read-only). Ask an admin to set your role to <b>operator</b> or <b>scheduler</b> to close tasks.</>}
            </div>
          )}

          {p.role === 'operator' && !p.operatorId && (
            <AlertBanner tone="warn">
              Your user account is not linked to an operator profile yet. Ask an admin to link your account under Operators &amp; Setup to close PM tasks.
            </AlertBanner>
          )}

          <div className="kanban-board desktop-only-kanban">
            {kanbanColumns.map((col) => (
              <section key={col.ariaLabel} className="kanban-col" aria-label={col.ariaLabel}>
                <div className="row-between u-padding-4px-6px">
                  <strong style={{ fontSize: 14, color: col.titleColor }}>{col.title}</strong>
                  <Badge tone={col.tone} size="sm">{col.items.length}</Badge>
                </div>
                {col.items.length === 0 ? <div className="card card-pad-lg text-center text-secondary-sm">{col.emptyText}</div> : col.items.map(p.renderTaskCard)}
              </section>
            ))}
          </div>

          <div className="mobile-only-block stack-sm">
            <SegmentedTabs
              ariaLabel="Filter PM tasks"
              className="task-filter-pills"
              fullWidth
              size="sm"
              value={p.taskFilter}
              onChange={p.onTaskFilterChange}
              items={[
                { id: 'open', label: 'Open' },
                { id: 'done', label: 'Completed' },
                { id: 'all', label: 'All' },
              ]}
            />
            {p.remainingMobileTasks.length === 0 ? (
              <div className="card card-pad-lg text-center text-secondary-sm">
                {p.nextUpTask && p.taskFilter !== 'done'
                  ? 'No other open PM tasks in this list.'
                  : 'No PM tasks match the selected filter.'}
              </div>
            ) : (
              p.remainingMobileTasks.map(p.renderTaskCard)
            )}
          </div>
        </>
      )}

      {p.undoToast && (
        <div
          role="status"
          aria-live="polite"
          className="row-md undo-toast undo-toast-surface"
        >
          <span><b>{p.undoToast.task.title}</b> marked done</span>
          <button
            type="button"
            className="btn btn-sm font-bold"
            onClick={() => p.undoToast && p.onUndoTask(p.undoToast)}
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={p.onDismissUndo}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 15,
              lineHeight: 1,
              minWidth: 36,
              minHeight: 36,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}
