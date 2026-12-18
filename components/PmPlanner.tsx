'use client';

import { useState, type CSSProperties } from 'react';
import dynamic from 'next/dynamic';
import { isMissingGensetsTableError } from '@/lib/gensets';
import { buildPrintDocumentTitle, printDocument } from '@/lib/print-document';
import PmLogSyncButton from '@/components/pm/PmLogSyncButton';
import PmDayInspector from '@/components/PmDayInspector';
import { MonthPickerButton, SlideOver } from '@/components/ui';
import PmPlannerModals, {
  formatPmDayHeading as formatDayHeading,
  formatPmShortDay as formatShortDay,
  pmActivityColor as activityColor,
  PM_PRESETS as PRESETS,
} from '@/components/PmPlannerModals';
import {
  PM_MONTHS_FULL as MONTHS_FULL,
  PM_WEEKDAYS as WD,
  usePmPlannerState,
  type PmPlannerProps,
} from '@/components/usePmPlannerState';

const PmExportModal = dynamic(() => import('@/components/PmExportModal'), { ssr: false });
const PmCompleteModal = dynamic(() => import('@/components/PmCompleteModal'), { ssr: false });
const PmLocationsManagerModal = dynamic(() => import('@/components/PmLocationsManagerModal'), { ssr: false });
const PmGensetsModal = dynamic(() => import('@/components/PmGensetsModal'), { ssr: false });

export type { PmPlannerProps };

export default function PmPlanner(p: PmPlannerProps) {
  const pm = usePmPlannerState(p);
  const [moreOpen, setMoreOpen] = useState(false);
  const activeFilterCount = (pm.statusFilter ? 1 : 0) + (pm.areaFilter ? 1 : 0);
  const completionPct = pm.counts.total > 0 ? Math.round((pm.counts.done / pm.counts.total) * 100) : 0;
  const orderedChips = [...pm.activityChips].sort(
    (a, b) => Number(b.count > 0) - Number(a.count > 0),
  );

  return (
    <div className="card-pad w-full pm-planner-page">
      {/* Top Toolbar */}
      <div className="no-print card card-pad-sm stack-sm pm-toolbar-compact" style={{ marginBottom: 8 }}>
        {/* Row 1: Date navigation + Primary CTA */}
        <div className="row-between u-flex-wrap-wrap-gap-6px">
          <div className="row-xs" style={{ flexWrap: 'nowrap', gap: 4, minWidth: 0, flex: '1 1 auto' }}>
            <button className="btn" onClick={() => pm.go(-1)} title="Previous" aria-label="Previous period">
              ‹
            </button>
            <MonthPickerButton value={p.month} onChange={pm.selectMonth} ariaLabel="Select month" />
            <button className="btn" onClick={() => pm.go(1)} title="Next" aria-label="Next period">
              ›
            </button>
            <button className="btn desktop-only" onClick={pm.goToday}>
              {pm.isPending ? 'Loading…' : 'Today'}
            </button>
            <h1 className="page-title pm-month-heading" style={{ fontSize: 16, margin: '0 4px' }}>
              {pm.monthLabel}
            </h1>
          </div>

          {p.canEdit && (
            <button className="btn btn-primary" style={{ flexShrink: 0, whiteSpace: 'nowrap' }} onClick={() => pm.openDraft(pm.blank(pm.selectedDate))}>
              + Schedule<span className="pm-label-desktop"> PM</span>
            </button>
          )}
        </div>

        {/* Row 2: View Toggle + Compact Actions / Filters */}
        <div className="row-between pm-toolbar-row2 u-flex-wrap-wrap-gap-6px">
          <div className="segmented-tabs segmented-tabs-sm" role="tablist" aria-label="Calendar view">
            {(['month', 'week'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={pm.view === v}
                className="segmented-tab"
                onClick={() => pm.setView(v)}
              >
                {v === 'month' ? 'Month' : 'Week'}
              </button>
            ))}
          </div>

          <div className="row-xs pm-toolbar-actions" style={{ flexWrap: 'wrap', gap: 6, minWidth: 0 }}>
            <button
              className="btn mobile-only-block"
              onClick={() => pm.setFiltersOpen((o) => !o)}
              aria-expanded={pm.filtersOpen}
            >
              {pm.filtersOpen ? 'Hide Filters' : `Filters${activeFilterCount ? ` (${activeFilterCount})` : ''}`}
            </button>
            <div className={pm.filtersOpen ? 'row-wrap' : 'row-wrap desktop-only'} style={{ maxWidth: '100%', minWidth: 0 }}>
              <select aria-label="Filter PM tasks by status" className="btn u-max-width-100-min-width-0" value={pm.statusFilter} onChange={(e) => pm.setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                <option value="planned">Planned</option>
                <option value="done">Done</option>
                <option value="postponed">Postponed</option>
              </select>
              <select aria-label="Filter PM tasks by area or site" className="btn u-max-width-100-min-width-0" value={pm.areaFilter} onChange={(e) => pm.setAreaFilter(e.target.value)}>
                <option value="">All areas</option>
                {pm.allLocations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <span className="desktop-only-flex">
              <button
                className="btn"
                onClick={() =>
                  printDocument({
                    title: buildPrintDocumentTitle(['BPWI_PM_Schedule', pm.monthLabel || p.month]),
                    preset: 'a4-landscape',
                  })
                }
              >
                Print
              </button>
              <button className="btn" onClick={pm.exportIcs}>
                Export .ics
              </button>
              {p.canExportCsv && (
                <button
                  className="btn"
                  onClick={() => pm.setExportCsvOpen(true)}
                  title="Choose timeframe (Month, Quarter, Full Year, Custom) and export PM Schedule as CSV"
                >
                  Export CSV
                </button>
              )}
              {p.canEdit && <PmLogSyncButton month={p.month} today={p.today} activityTypes={p.activityTypes} />}
              {p.canManageGensets && (
                <button
                  className="btn"
                  onClick={() => pm.setManageGensetsOpen(true)}
                  title="Manage Genset Control #s and site assignments"
                >
                  Gensets ({pm.gensets.length})
                </button>
              )}
              {p.canEdit && (
                <button className="btn" onClick={pm.openEditActivities} title="Edit activity names & colors">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                  </svg>
                  <span className="pm-label-desktop"> Edit</span>
                </button>
              )}
            </span>
            <button
              type="button"
              className="btn mobile-only-block"
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(true)}
            >
              More
            </button>
          </div>
        </div>

        {/* Row 3: Single-row Horizontal Category Chip Strip */}
        <div className="pm-chip-strip" role="group" aria-label="Activity type filters">
          <button
            type="button"
            className="pm-chip-pill"
            onClick={() => pm.setTypeFilter('')}
            style={{
              background: !pm.typeFilter ? 'var(--text)' : 'var(--surface-muted)',
              color: !pm.typeFilter ? 'var(--surface)' : 'var(--text)',
              border: '1px solid transparent',
            }}
          >
            <span>All</span>
            <span style={{ opacity: 0.78, fontSize: 12 }}>· {pm.counts.total}</span>
          </button>
          {orderedChips.map((c) => {
            const active = pm.typeFilter === c.type;
            return (
              <button
                key={c.type}
                type="button"
                onClick={() => pm.setTypeFilter(active ? '' : c.type)}
                className="pm-chip-pill"
                style={{
                  border: `1.5px solid ${active ? c.color : 'var(--border)'}`,
                  background: active ? `color-mix(in srgb, ${c.color} 16%, var(--surface))` : 'var(--surface)',
                  color: 'var(--text)',
                  opacity: pm.typeFilter && !active ? 0.55 : c.count === 0 && !active ? 0.72 : 1,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: c.color,
                    flexShrink: 0,
                  }}
                />
                <span>{c.short}</span>
                <span style={{ fontSize: 12, opacity: active ? 0.88 : 0.65 }}>{c.count}</span>
              </button>
            );
          })}
        </div>

        {/* Row 4: Completion Progress & Summary Strip */}
        <div className="stack-xs pm-summary-strip">
          <div className="pm-progress-track" aria-hidden="true">
            <div className="pm-progress-fill" style={{ width: `${completionPct}%` }} />
          </div>
          <div className="row-between-wrap text-secondary-xs">
            <div className="row-wrap u-gap-10px">
              <span>
                <strong style={{ color: 'var(--ok-fg)' }}>●</strong> <b>{pm.counts.done}/{pm.counts.total}</b> done
              </span>
              <span>
                <strong style={{ color: 'var(--primary)' }}>●</strong> <b>{pm.counts.planned}</b> planned
              </span>
            </div>
            {pm.nextTask && (
              <span className="truncate pm-next-line u-max-width-100">
                <strong className="u-color-var-accent">Next:</strong> <b>{formatShortDay(pm.nextTask.scheduled_date)}</b>{' '}
                {PRESETS[pm.nextTask.activity_type]?.short ?? pm.nextTask.title}
                {pm.nextTask.locations.length ? ` · ${pm.nextTask.locations[0]}` : ''}
              </span>
            )}
          </div>
          {pm.msg && (
            <div role="alert" className="text-danger-sm font-bold">
              {pm.msg}
            </div>
          )}
        </div>
      </div>

      {/* Print-Only Full-Page Title Header */}
      <div className="pm-print-header">
        <div className="pm-print-title">Preventive Maintenance Schedule — {pm.monthLabel}</div>
        <div className="pm-print-meta">
          {pm.counts.done}/{pm.counts.total} done · {pm.counts.planned} planned
          {pm.areaFilter ? ` · ${pm.areaFilter}` : ''}
          {pm.statusFilter ? ` · ${pm.statusFilter}` : ''}
        </div>
      </div>

      {/* Main Split: Calendar Grid + Day Inspector Sidebar */}
      <div className="pm-layout">
        {/* Calendar Grid */}
        <div
          className="pm-calendar-grid"
          data-rows={Math.max(1, Math.round(pm.gridDays.length / 7))}
        >
          {WD.map((d) => (
            <div
              key={d}
              className="section-eyebrow text-center"
              style={{ background: 'var(--surface-muted)', color: 'var(--text-secondary)', padding: '6px 4px' }}
            >
              {d}
            </div>
          ))}

          {pm.gridDays.map((d) => {
            const inMonth = d.startsWith(p.month);
            const isToday = d === p.today;
            const isSelected = d === pm.selectedDate;
            const dayNum = +d.slice(8);
            const list = pm.byDate.get(d) ?? [];
            const hol = pm.holidayByDate.get(d);

            return (
              <div
                key={d}
                className={pm.view === 'week' ? 'pm-day-cell pm-day-cell-week' : 'pm-day-cell'}
                onClick={() => pm.setSelectedDate(d)}
                onDoubleClick={() => p.canEdit && pm.setDraft(pm.blank(d))}
                onDragOver={(e) => {
                  if (p.canEdit) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!p.canEdit) return;
                  const taskId = e.dataTransfer.getData('text/plain');
                  if (taskId) void pm.rescheduleTask(taskId, d);
                }}
                style={{
                  background: isToday
                    ? 'var(--surface-muted)'
                    : hol
                      ? 'rgba(220, 38, 38, 0.035)'
                      : inMonth
                        ? 'var(--surface)'
                        : 'var(--bg)',
                  padding: 4,
                  cursor: 'pointer',
                  outline: isSelected ? '2px solid var(--teal)' : 'none',
                  outlineOffset: -2,
                }}
              >
                <div className="text-center" style={{ marginBottom: 4 }}>
                  <button
                    type="button"
                    className="pm-day-date-btn"
                    aria-label={`${dayNum === 1 ? `${MONTHS_FULL[+d.slice(5, 7) - 1].slice(0, 3)} 1, ` : ''}${formatDayHeading(d)}${hol ? `, Holiday: ${hol.name}` : ''}, ${list.length} PM ${list.length === 1 ? 'task' : 'tasks'}${isToday ? ', Today' : ''}`}
                    aria-pressed={isSelected}
                    onClick={(e) => {
                      e.stopPropagation();
                      pm.setSelectedDate(d);
                    }}
                    onKeyDown={(e) => {
                      if (e.key.toLowerCase() === 'n' && p.canEdit) {
                        e.preventDefault();
                        pm.setDraft(pm.blank(d));
                      }
                    }}
                    style={{
                      fontSize: 12,
                      background: isToday ? 'var(--primary)' : hol ? 'var(--danger-bg)' : 'transparent',
                      color: isToday ? 'var(--primary-fg)' : hol ? 'var(--danger-fg)' : inMonth ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                    title={hol ? hol.name : undefined}
                  >
                    {dayNum === 1 ? `${MONTHS_FULL[+d.slice(5, 7) - 1].slice(0, 3)} 1` : dayNum}
                  </button>
                </div>

                {hol && (
                  <div
                    className="pm-desktop-pill pm-holiday-banner truncate"
                    title={`${hol.name} (${hol.holiday_type.replace(/_/g, ' ')})`}
                  >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="u-flex-shrink-0">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                    <span className="truncate">{hol.name}</span>
                  </div>
                )}

                {/* Mobile compact dots (<= 640px) */}
                {list.length > 0 && (
                  <div className="pm-mobile-dots" aria-hidden="true">
                    {list.map((t) => {
                      const meta = pm.activityMeta.get(t.activity_type);
                      const color = meta?.color ?? activityColor(t.activity_type, t.title);
                      return (
                        <span
                          key={t.id}
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: t.status === 'done' ? 'transparent' : color,
                            border: `2px solid ${color}`,
                          }}
                        />
                      );
                    })}
                  </div>
                )}

                {list.map((t) => {
                  const meta = pm.activityMeta.get(t.activity_type);
                  const color = meta?.color ?? activityColor(t.activity_type, t.title);
                  const isDone = t.status === 'done';
                  const conflict = pm.hasConflict(t);
                  const shortTitle = meta?.short ?? t.title;
                  const fullTitle = meta?.label ?? t.title;
                  const chipText = t.locations.length ? `${shortTitle} - ${t.locations[0]}` : shortTitle;

                  return (
                    <div
                      key={t.id}
                      className={`pm-desktop-pill pm-task-chip${isDone ? ' is-done' : ''}`}
                      draggable={p.canEdit}
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)}
                      onClick={(e) => e.stopPropagation()}
                      title={`${fullTitle}\n${t.locations.join(', ')}${t.asset ? '\n' + t.asset : ''}\n${t.assigned_operator_ids
                        .map((id) => pm.opBy.get(id)?.full_name)
                        .filter(Boolean)
                        .join(', ')}${conflict ? '\nCrew conflict (RD/off/leave)' : ''}`}
                      style={{ '--pm-chip-color': color } as CSSProperties & { '--pm-chip-color': string }}
                    >
                      <button
                        type="button"
                        className={`pm-task-check-btn${isDone ? ' is-done' : ''}`}
                        aria-label={isDone ? `Mark ${chipText} as planned` : `Mark ${chipText} as done`}
                        title={isDone ? 'Mark as planned' : 'Mark as done'}
                        disabled={!p.canEdit}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!p.canEdit) return;
                          if (isDone) void pm.updateTask(t, { status: 'planned' });
                          else pm.setCompleteModal({ task: t, mode: 'complete' });
                        }}
                        style={{ cursor: p.canEdit ? 'pointer' : 'default' }}
                      >
                        {isDone && (
                          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        )}
                      </button>
                      <button
                        type="button"
                        className="pm-task-open-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          pm.setSelectedDate(d);
                          if (p.canEdit) pm.setDraft(pm.edit(t));
                        }}
                      >
                        <span
                          className="flex-1 truncate"
                          style={isDone ? { opacity: 0.72 } : undefined}
                        >
                          {chipText}
                        </span>
                        {conflict && (
                          <span
                            title="Crew conflict (RD/off/leave)"
                            aria-label="Crew conflict"
                            className="pm-conflict-dot"
                          />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}

          <div className="pm-calendar-legend">
            <span>
              <strong aria-hidden="true">●</strong> Planned (filled, colored by task type)
            </span>
            <span>
              <strong aria-hidden="true">○</strong> Completed (hollow)
            </span>
            <span>
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: 14,
                  height: 14,
                  borderRadius: 999,
                  verticalAlign: '-2px',
                  background: 'var(--danger-bg)',
                  border: '1px solid var(--danger-fg)',
                }}
              />{' '}
              Holiday (shaded date)
            </span>
          </div>
        </div>

        {/* Right-Hand Day Inspector Sidebar */}
        <PmDayInspector
          selectedDate={pm.selectedDate}
          heading={formatDayHeading(pm.selectedDate)}
          dayRel={pm.dayRel}
          holiday={pm.holidayByDate.get(pm.selectedDate)}
          onDuty={pm.onDuty}
          onRest={pm.onRest}
          onLeave={pm.onLeave}
          dayStandby={pm.dayStandby}
          dayTasks={pm.dayTasks}
          operators={p.operators}
          opBy={pm.opBy}
          activityMeta={pm.activityMeta}
          fallbackColor={activityColor}
          getOperatorConflict={pm.getOperatorConflict}
          canEdit={p.canEdit}
          onUpdateTask={(t, patch) => void pm.updateTask(t, patch)}
          onRequestComplete={(t, mode) => pm.setCompleteModal({ task: t, mode })}
          onEditTask={(t) => pm.openDraft(pm.edit(t))}
          onRemoveTask={(target) => pm.remove('one', target)}
          onCreateNewTask={() => pm.openDraft(pm.blank(pm.selectedDate))}
          activityTypes={p.activityTypes}
        />
      </div>

      <PmPlannerModals
        canEdit={p.canEdit}
        draft={pm.draft}
        setDraft={pm.setDraft}
        busy={pm.busy}
        onSave={() => void pm.save()}
        onRequestRemove={pm.remove}
        confirmDel={pm.confirmDel}
        onCancelDelete={() => pm.setConfirmDel(null)}
        onExecuteDelete={() => void pm.executeRemove()}
        editActsOpen={pm.editActsOpen}
        setEditActsOpen={pm.setEditActsOpen}
        actDraft={pm.actDraft}
        setActDraft={pm.setActDraft}
        savingActs={pm.savingActs}
        onSaveActivities={() => void pm.saveActivities()}
        activityChips={pm.activityChips}
        operators={p.operators}
        holidayByDate={pm.holidayByDate}
        getOperatorConflict={pm.getOperatorConflict}
        savedLocationCatalog={pm.savedLocationCatalog}
        onOpenManageLocations={() => pm.setManageLocsOpen(true)}
        gensets={pm.gensets}
        onOpenManageGensets={p.canManageGensets ? () => pm.setManageGensetsOpen(true) : undefined}
        modalError={pm.msg}
      />

      {pm.manageLocsOpen && (
        <PmLocationsManagerModal
          open
          orgId={p.orgId}
          canEdit={p.canEdit}
          tableReady={p.pmLocationsTableReady ?? true}
          pmLocations={pm.pmLocations}
          setPmLocations={pm.setPmLocations}
          areas={p.areas}
          onClose={() => pm.setManageLocsOpen(false)}
        />
      )}

      {p.canManageGensets && pm.manageGensetsOpen && (
        <PmGensetsModal
          open
          orgId={p.orgId}
          canEdit={p.canManageGensets}
          tableReady={p.gensetsTableReady ?? !isMissingGensetsTableError(null)}
          gensets={pm.gensets}
          setGensets={pm.setGensets}
          savedLocations={pm.savedLocationCatalog}
          onClose={() => pm.setManageGensetsOpen(false)}
        />
      )}

      {pm.exportCsvOpen && p.canExportCsv && (
        <PmExportModal
          currentMonth={p.month}
          typeFilter={pm.typeFilter}
          statusFilter={pm.statusFilter}
          areaFilter={pm.areaFilter}
          onClose={() => pm.setExportCsvOpen(false)}
        />
      )}

      {pm.completeModal && (
        <PmCompleteModal
          open
          mode={pm.completeModal.mode}
          task={pm.completeModal.task}
          operators={p.operators}
          currentOperatorId={p.operatorId}
          busy={pm.completeBusy}
          onCancel={() => pm.setCompleteModal(null)}
          onConfirm={(payload) => pm.confirmComplete(payload)}
        />
      )}

      <SlideOver
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="PM Schedule Actions"
        titleId="pm-more-sheet-title"
        size="sm"
      >
        <div className="stack-xs">
          <button
            type="button"
            className="btn w-full"
            onClick={() => {
              setMoreOpen(false);
              pm.goToday();
            }}
          >
            Jump to Today
          </button>
          {p.canManageGensets && (
            <button
              type="button"
              className="btn w-full"
              onClick={() => {
                setMoreOpen(false);
                pm.setManageGensetsOpen(true);
              }}
            >
              Gensets ({pm.gensets.length})
            </button>
          )}
          {p.canEdit && (
            <button
              type="button"
              className="btn w-full"
              onClick={() => {
                setMoreOpen(false);
                pm.openEditActivities();
              }}
            >
              Edit Activity Categories
            </button>
          )}
          <button
            type="button"
            className="btn w-full"
            onClick={() => {
              setMoreOpen(false);
              pm.exportIcs();
            }}
          >
            Export .ics
          </button>
          {p.canExportCsv && (
            <button
              type="button"
              className="btn w-full"
              onClick={() => {
                setMoreOpen(false);
                pm.setExportCsvOpen(true);
              }}
            >
              Export CSV
            </button>
          )}
          <button
            type="button"
            className="btn w-full"
            onClick={() => {
              setMoreOpen(false);
              printDocument({
                title: buildPrintDocumentTitle(['BPWI_PM_Schedule', pm.monthLabel || p.month]),
                preset: 'a4-landscape',
              });
            }}
          >
            Print / Save PDF
          </button>
        </div>
      </SlideOver>
    </div>
  );
}
