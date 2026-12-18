'use client';

import { useMemo, useRef, useState } from 'react';
import { mobileCell, mobileCoverage, type MobileRosterProps } from './roster-mobile';
import { RosterMonth, RosterTimeline } from './RosterMobileDetails';
import { Badge, SlideOver } from '@/components/ui';
import { addIsoDays, formatShortDayDate } from '@/lib/date';
import {
  DEFAULT_STATION_CODE,
  findOffShift,
  formatRosterCellLabel,
  formatShiftCode,
} from '@/lib/roster-helpers';

function formatShortMobileDate(dateYmd: string, _dowLabel: string, todayYmd: string): string {
  const formatted = formatShortDayDate(dateYmd);
  return dateYmd === todayYmd ? `${formatted} · Today` : formatted;
}

export type MobileViewMode = 'day' | 'week' | 'month' | 'timeline';

export default function RosterMobileViews(p: MobileRosterProps) {
  const [view, setView] = useState<MobileViewMode>('day');
  const [legendOpen, setLegendOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() =>
    p.today.startsWith(p.month) ? p.today : `${p.month}-01`,
  );
  const [selectedOpId, setSelectedOpId] = useState(() =>
    p.operatorId && p.operators.some((o) => o.id === p.operatorId)
      ? p.operatorId
      : p.operators[0]?.id ?? '',
  );
  const swipeStartX = useRef<number | null>(null);
  const myOp = p.operatorId ? p.operators.find((o) => o.id === p.operatorId) : undefined;
  const shiftLegendList = p.shifts ?? Array.from(p.shiftBy.values());

  const activeDate = p.days.some((d) => d.date === selectedDate)
    ? selectedDate
    : p.today.startsWith(p.month) && p.days.some((d) => d.date === p.today)
      ? p.today
      : (p.days[0]?.date ?? `${p.month}-01`);

  const selectedDayIdx = Math.max(
    0,
    p.days.findIndex((d) => d.date === activeDate),
  );

  // Week slice around selectedDate (7 days)
  const weekDays = useMemo(() => {
    const cur = p.days[selectedDayIdx];
    if (!cur) return p.days.slice(0, 7);
    const startIdx = Math.max(0, selectedDayIdx - cur.dow);
    return p.days.slice(startIdx, startIdx + 7);
  }, [p.days, selectedDayIdx]);

  /**
   * `crossMonth` lets the Day view's arrows continue into the neighbouring month, so that view does not need a
   * second set of month arrows in the header. Other views keep clamping to the loaded month.
   */
  function stepDay(delta: number, crossMonth = false) {
    const rawIdx = selectedDayIdx + delta;
    if (crossMonth && p.onGoMonth && (rawIdx < 0 || rawIdx > p.days.length - 1)) {
      setSelectedDate(addIsoDays(activeDate, delta));
      p.onGoMonth(delta > 0 ? 1 : -1);
      return;
    }
    const nextIdx = Math.min(p.days.length - 1, Math.max(0, rawIdx));
    if (p.days[nextIdx]) setSelectedDate(p.days[nextIdx].date);
  }

  function stepWeek(delta: number) {
    stepDay(delta * 7);
  }

  const activeOpId = p.operators.some((o) => o.id === selectedOpId) ? selectedOpId : p.operators[0]?.id ?? '';
  const offShift = useMemo(() => findOffShift(Array.from(p.shiftBy.values())), [p.shiftBy]);

  const dayCoverage = mobileCoverage(p, activeDate);

  return (
    <div className="mobile-only-schedule no-print">
      {/* Compact Mobile Header */}
      <div className="mobile-roster-header">
        <div className="row-xs roster-mobile-nav">
          {p.onGoMonth && view !== 'day' && (
            <button
              type="button"
              className="btn mobile-roster-chevron-btn"
              aria-label="Previous month in mobile roster"
              onClick={() => p.onGoMonth?.(-1)}
            >
              ‹
            </button>
          )}
          <span className="truncate roster-mobile-title">
            {p.monthLabel || formatShortMobileDate(`${p.month}-01`, '', p.today)}
          </span>
          {p.onGoMonth && view !== 'day' && (
            <button
              type="button"
              className="btn mobile-roster-chevron-btn"
              aria-label="Next month in mobile roster"
              onClick={() => p.onGoMonth?.(1)}
            >
              ›
            </button>
          )}
        </div>
        <div className="row-xs roster-mobile-actions">
          {p.onGoToday && view !== 'day' && (activeDate !== p.today || !p.today.startsWith(p.month)) && (
            <button
              type="button"
              className="btn mobile-roster-edit-btn"
              aria-label="Jump to today in mobile roster"
              onClick={() => {
                if (p.today.startsWith(p.month)) setSelectedDate(p.today);
                p.onGoToday?.();
              }}
            >
              Today
            </button>
          )}
          {view !== 'day' && (
            <button
              type="button"
              className="btn mobile-roster-icon-btn"
              aria-label="Open shift legend"
              onClick={() => setLegendOpen(true)}
            >
              ⓘ
            </button>
          )}
          {p.canOperate && p.onToggleEditMode && (
            <button
              type="button"
              className={p.editMode ? 'btn btn-primary mobile-roster-edit-btn' : 'btn mobile-roster-edit-btn'}
              aria-label={
                p.editMode
                  ? 'Finish editing schedule'
                  : p.isPropose
                    ? 'Propose schedule changes on mobile'
                    : 'Edit shifts on mobile'
              }
              onClick={p.onToggleEditMode}
            >
              {p.editMode ? 'Done' : p.isPropose ? 'Propose' : 'Edit'}
            </button>
          )}
        </div>
      </div>

      {p.onSearchChange && Boolean(p.search) && (
        <input
          type="search"
          className="input"
          aria-label="Search operator in mobile roster"
          placeholder="Search operator…"
          value={p.search ?? ''}
          onChange={(e) => p.onSearchChange?.(e.target.value)}
        />
      )}

      {/* Mobile View Mode Tabs */}
      <div className="mobile-roster-tabs" role="tablist" aria-label="Schedule view mode">
        {(
          [
            ['day', 'Day'],
            ['week', 'Week'],
            ['month', 'Month'],
            ['timeline', 'Timeline'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            className="mobile-roster-tab"
            aria-selected={view === id}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. DAY VIEW (Default on mobile) */}
      {view === 'day' && (
        <div className="u-display-grid-gap-8px">
          <div className="mobile-day-strip-row">
            <button type="button" className="mobile-day-nav-btn" onClick={() => stepDay(-1, true)} aria-label="Previous day">
              ‹
            </button>
            <div className="mobile-day-strip" role="group" aria-label="Select day">
              {weekDays.map((d) => {
                const isSel = d.date === activeDate;
                const isToday = d.date === p.today;
                return (
                  <button
                    key={d.date}
                    type="button"
                    className={`mobile-day-pill${isSel ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
                    aria-pressed={isSel}
                    aria-label={`${d.dowLabel.slice(0, 2)} ${d.dayNum}, ${formatShortMobileDate(d.date, d.dowLabel, p.today)}`}
                    onClick={() => setSelectedDate(d.date)}
                  >
                    <span className="mobile-day-pill-dow">{d.dowLabel.slice(0, 2)}</span>
                    {/* Whitespace keeps the visible text "Su 6" (not "Su6") for name-in-label checks. */}
                    {' '}
                    <span className="mobile-day-pill-num">{d.dayNum}</span>
                  </button>
                );
              })}
            </div>
            <button type="button" className="mobile-day-nav-btn" onClick={() => stepDay(1, true)} aria-label="Next day">
              ›
            </button>
          </div>

          {myOp && (() => {
            const vis = mobileCell(p, offShift, myOp.id, activeDate);
            const { effShift, isOffArea, area: a, standby: sb } = vis;
            const myPillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: p.canEdit ? 'Assign' : '—' });
            return (
              <div className="mobile-roster-you-card">
                <div className="u-min-width-0">
                  <div className="roster-mobile-name">
                    You · {myPillLabel}
                  </div>
                  <div className="truncate roster-mobile-detail">
                    {formatShortMobileDate(activeDate, '', p.today)} · {myOp.full_name}
                  </div>
                </div>
                <div className="mobile-roster-row-actions">
                  {sb && <Badge tone="violet" size="sm">{sb.standby_type}</Badge>}
                  <button
                    type="button"
                    className={`mobile-shift-pill ${vis.isWorking ? 'is-work' : 'is-off'}${isOffArea ? ' cell-leave' : ''}`}
                    disabled={!p.canEdit}
                    onClick={() => { if (p.canEdit) p.onCellTap(myOp.id, activeDate); }}
                    style={vis.style}
                  >
                    {myPillLabel}
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="row-between-wrap roster-mobile-counts">
            <div className="mobile-coverage-line text-secondary-xs tabular-nums" aria-label="Coverage for the selected day">
              <span><strong>{dayCoverage.duty}</strong> on duty</span>
              <span><strong>{dayCoverage.sb}</strong> standby</span>
              {dayCoverage.off > 0 && <span><strong>{dayCoverage.off}</strong> off</span>}
              {dayCoverage.leave > 0 && <span><strong>{dayCoverage.leave}</strong> leave</span>}
              <button
                type="button"
                className="btn-link"
                aria-label="Open shift legend"
                onClick={() => setLegendOpen(true)}
              >
                Legend
              </button>
            </div>
            {p.onGoToday && (activeDate !== p.today || !p.today.startsWith(p.month)) && (
              <button
                type="button"
                className="btn btn-xs"
                aria-label="Jump to today in mobile roster"
                onClick={() => {
                  if (p.today.startsWith(p.month)) setSelectedDate(p.today);
                  p.onGoToday?.();
                }}
              >
                Today
              </button>
            )}
          </div>

          <div className="card mobile-roster-list">
            {/* Your own row is the hero card above, so it is not repeated in the list. */}
            {p.operators.filter((op) => !myOp || op.id !== myOp.id).map((op) => {
              const vis = mobileCell(p, offShift, op.id, activeDate);
              const { effShift, isOffArea, area: a, standby: sb } = vis;
              const pillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: p.canEdit ? 'Assign' : '—' });

              return (
                <div
                  key={op.id}
                  className={`mobile-roster-row${sb ? ' is-standby' : ''}`}
                >
                  <div className="roster-mobile-person">
                    <div className="truncate roster-mobile-name">
                      {op.full_name}
                      {op.id === p.operatorId && (
                        <span className="roster-mobile-me">(Me)</span>
                      )}
                    </div>
                    {op.position && <div className="text-secondary-xs truncate">{op.position}</div>}
                  </div>

                  <div className="mobile-roster-row-actions">
                    {sb && (
                      <Badge tone="violet" size="sm">{sb.standby_type}</Badge>
                    )}
                    <button
                      type="button"
                      className={`mobile-shift-pill ${vis.isWorking ? 'is-work' : 'is-off'}${isOffArea ? ' cell-leave' : ''}`}
                      disabled={!p.canEdit}
                      onClick={() => {
                        if (p.canEdit) p.onCellTap(op.id, activeDate);
                      }}
                      style={vis.style}
                    >
                      {pillLabel}
                    </button>
                    {p.canEdit && (
                      <button
                        type="button"
                        className="mobile-row-menu-btn"
                        aria-label={`More actions for ${op.full_name}`}
                        onClick={(e) => p.onCellMenu(op, activeDate, { clientX: e.clientX, clientY: e.clientY })}
                      >
                        ⋯
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. WEEK VIEW (Horizontally swipeable) */}
      {view === 'week' && (
        <div
          className="u-display-grid-gap-8px"
          onTouchStart={(e) => {
            swipeStartX.current = e.touches[0].clientX;
          }}
          onTouchEnd={(e) => {
            if (swipeStartX.current === null) return;
            const dx = e.changedTouches[0].clientX - swipeStartX.current;
            swipeStartX.current = null;
            if (dx > 55) stepWeek(-1);
            else if (dx < -55) stepWeek(1);
          }}
        >
          <div className="card mobile-day-picker-bar roster-week-nav">
            <button className="btn btn-sm" onClick={() => stepWeek(-1)}>
              ‹ Prev
            </button>
            <span className="u-font-size-12-5px-font-weight-700">
              {weekDays[0]?.date ? formatShortDayDate(weekDays[0].date) : ''} – {weekDays[weekDays.length - 1]?.date ? formatShortDayDate(weekDays[weekDays.length - 1].date) : ''}
            </span>
            <button className="btn btn-sm" onClick={() => stepWeek(1)}>
              Next ›
            </button>
          </div>

          {p.operators.map((op) => (
            <div key={op.id} className="card roster-week-card">
              <div className="u-font-size-13-5px-font-weight-700">{op.full_name}</div>
              <div className="roster-week" style={{ gridTemplateColumns: `repeat(${weekDays.length}, 1fr)` }}>
                {weekDays.map((d) => {
                  const vis = mobileCell(p, offShift, op.id, d.date);
                  const { effShift, isOffArea, area: a, standby: sb } = vis;
                  const cellShort = a?.code ?? (effShift && !effShift.is_off ? DEFAULT_STATION_CODE : formatShiftCode(effShift?.code) || '—');
                  return (
                    <button
                      type="button"
                      key={d.date}
                      disabled={!p.canEdit}
                      onClick={() => { if (p.canEdit) p.onCellTap(op.id, d.date); }}
                      className={`mobile-week-cell ${vis.isWorking ? 'is-work' : 'is-off'}${sb ? ' is-standby' : ''}${isOffArea ? ' cell-leave' : ''}`}
                      style={vis.style}
                    >
                      <span className="roster-week-label">{d.dowLabel} {d.dayNum}</span>
                      <span>{cellShort}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {view === 'month' && (
        <RosterMonth roster={p} offShift={offShift} activeDate={activeDate} setSelectedDate={setSelectedDate} />
      )}
      {view === 'timeline' && (
        <RosterTimeline roster={p} offShift={offShift} activeOpId={activeOpId} setSelectedOpId={setSelectedOpId} />
      )}
      <SlideOver
        open={legendOpen}
        onClose={() => setLegendOpen(false)}
        title="Shift Legend"
        titleId="mobile-shift-legend-title"
        size="sm"
      >
        <div className="stack-sm">
          {shiftLegendList.map((s) => (
            <div key={s.id} className="row-between roster-legend-row">
              <span
                className="roster-shift-swatch" style={{ backgroundColor: s.background_color, color: s.text_color }}
              >
                {formatShiftCode(s.code)}
              </span>
              <span className="text-secondary-sm roster-legend-description">
                {s.description || (s.is_off ? 'Rest / Off' : `${s.duration_hours}h shift`)}
              </span>
            </div>
          ))}
        </div>
      </SlideOver>
    </div>
  );
}
