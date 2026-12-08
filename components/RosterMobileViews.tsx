'use client';

import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { Badge, SlideOver } from '@/components/ui';
import { addIsoDays, formatShortDayDate } from '@/lib/date';
import {
  DEFAULT_STATION_CODE,
  findOffShift,
  formatRosterCellLabel,
  formatShiftCode,
  isHolidayArea,
  isLeaveArea,
  isOffPartnerArea,
  isRestArea,
  resolveShiftAccentColors,
} from '@/lib/roster-helpers';

function formatShortMobileDate(dateYmd: string, _dowLabel: string, todayYmd: string): string {
  const formatted = formatShortDayDate(dateYmd);
  return dateYmd === todayYmd ? `${formatted} · Today` : formatted;
}

type Op = { id: string; full_name: string; position: string | null };
type Shift = {
  id: string;
  code: string;
  description: string | null;
  duration_hours: number;
  background_color: string;
  text_color: string;
  is_off: boolean;
};
type Area = {
  id: string;
  code: string;
  name: string | null;
  category: string;
  background_color: string;
  text_color: string;
};
type Row = {
  operator_id: string;
  schedule_date: string;
  shift_type_id: string | null;
  area_code_id: string | null;
};
type Standby = {
  operator_id: string;
  schedule_date: string;
  standby_type: string;
};
type DayInfo = { date: string; dayNum: number; dow: number; dowLabel: string; isWeekend: boolean };

export type MobileViewMode = 'day' | 'week' | 'month' | 'timeline';

function cellKey(opId: string, date: string) {
  return `${opId}:${date}`;
}

export default function RosterMobileViews(p: {
  month: string;
  monthLabel?: string;
  today: string;
  days: DayInfo[];
  operators: Op[];
  operatorId?: string | null;
  cell: Map<string, Row>;
  standbyMap: Map<string, Standby>;
  shiftBy: Map<string, Shift>;
  areaBy: Map<string, Area>;
  shifts?: Shift[];
  search?: string;
  onSearchChange?: (val: string) => void;
  canOperate?: boolean;
  editMode?: boolean;
  isPropose?: boolean;
  onToggleEditMode?: () => void;
  onGoMonth?: (delta: number) => void;
  onGoToday?: () => void;
  canEdit: boolean;
  onCellTap: (opId: string, date: string) => void;
  onCellMenu: (op: Op, date: string, e?: { clientX: number; clientY: number }) => void;
}) {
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

  // Monthly calendar leading blanks
  const leadingBlanks = p.days[0]?.dow ?? 0;
  const activeOpId = p.operators.some((o) => o.id === selectedOpId) ? selectedOpId : p.operators[0]?.id ?? '';
  const offShift = useMemo(() => findOffShift(Array.from(p.shiftBy.values())), [p.shiftBy]);

  const dayCoverage = useMemo(() => {
    let duty = 0;
    let sb = 0;
    let off = 0;
    let leave = 0;
    for (const op of p.operators) {
      const k = cellKey(op.id, activeDate);
      const r = p.cell.get(k);
      const s = r?.shift_type_id ? p.shiftBy.get(r.shift_type_id) : undefined;
      const a = r?.area_code_id ? p.areaBy.get(r.area_code_id) : undefined;
      if (p.standbyMap.has(k)) sb += 1;
      if (isLeaveArea(a)) leave += 1;
      else if (isRestArea(a) || isHolidayArea(a) || s?.is_off) off += 1;
      else if (s && !s.is_off) duty += 1;
    }
    return { duty, sb, off, leave };
  }, [activeDate, p.areaBy, p.cell, p.operators, p.shiftBy, p.standbyMap]);

  function resolveMobileCellVisual(s: Shift | undefined, a: Area | undefined) {
    if (isOffPartnerArea(a)) {
      const effShift = offShift ?? s;
      return {
        effShift,
        isOffArea: true,
        isWorking: false,
        accentLight: undefined as string | undefined,
        accentDark: undefined as string | undefined,
      };
    }
    const isWorking = Boolean(s && !s.is_off);
    const accents = isWorking ? resolveShiftAccentColors(s) : null;
    return {
      effShift: s,
      isOffArea: false,
      isWorking,
      accentLight: accents?.light,
      accentDark: accents?.dark,
    };
  }

  function shiftAccentVars(vis: ReturnType<typeof resolveMobileCellVisual>): CSSProperties | undefined {
    if (vis.isWorking && vis.accentLight && vis.accentDark) {
      return {
        '--shift-accent-light': vis.accentLight,
        '--shift-accent-dark': vis.accentDark,
      } as CSSProperties;
    }
    return undefined;
  }

  return (
    <div className="mobile-only-schedule no-print">
      {/* Compact Mobile Header */}
      <div className="mobile-roster-header">
        <div className="row-xs" style={{ gap: 2, minWidth: 0 }}>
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
          <span style={{ fontWeight: 700, fontSize: 15.5, color: 'var(--text)' }} className="truncate">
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
        <div className="row-xs" style={{ gap: 4, flexShrink: 0 }}>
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
        <div style={{ display: 'grid', gap: 8 }}>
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
            const k = cellKey(myOp.id, activeDate);
            const r = p.cell.get(k);
            const s = r?.shift_type_id ? p.shiftBy.get(r.shift_type_id) : undefined;
            const a = r?.area_code_id ? p.areaBy.get(r.area_code_id) : undefined;
            const sb = p.standbyMap.get(k);
            const vis = resolveMobileCellVisual(s, a);
            const { effShift, isOffArea } = vis;
            const myPillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: p.canEdit ? 'Assign' : '—' });
            return (
              <div className="mobile-roster-you-card">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>
                    You · {myPillLabel}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }} className="truncate">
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
                    style={{ ...shiftAccentVars(vis), cursor: p.canEdit ? 'pointer' : 'default' }}
                  >
                    {myPillLabel}
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="row-between-wrap" style={{ gap: 6, alignItems: 'center', fontSize: 12, padding: '2px 2px' }}>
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
              const k = cellKey(op.id, activeDate);
              const r = p.cell.get(k);
              const s = r?.shift_type_id ? p.shiftBy.get(r.shift_type_id) : undefined;
              const a = r?.area_code_id ? p.areaBy.get(r.area_code_id) : undefined;
              const sb = p.standbyMap.get(k);
              const vis = resolveMobileCellVisual(s, a);
              const { effShift, isOffArea } = vis;
              const pillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: p.canEdit ? 'Assign' : '—' });

              return (
                <div
                  key={op.id}
                  className={`mobile-roster-row${sb ? ' is-standby' : ''}`}
                >
                  <div style={{ minWidth: 0, flex: '1 1 120px' }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }} className="truncate">
                      {op.full_name}
                      {op.id === p.operatorId && (
                        <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>(Me)</span>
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
                      style={{ ...shiftAccentVars(vis), cursor: p.canEdit ? 'pointer' : 'default' }}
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
          style={{ display: 'grid', gap: 8 }}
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
          <div className="card mobile-day-picker-bar" style={{ justifyContent: 'space-between' }}>
            <button className="btn btn-sm" onClick={() => stepWeek(-1)}>
              ‹ Prev
            </button>
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>
              {weekDays[0]?.date ? formatShortDayDate(weekDays[0].date) : ''} – {weekDays[weekDays.length - 1]?.date ? formatShortDayDate(weekDays[weekDays.length - 1].date) : ''}
            </span>
            <button className="btn btn-sm" onClick={() => stepWeek(1)}>
              Next ›
            </button>
          </div>

          {p.operators.map((op) => (
            <div key={op.id} className="card" style={{ padding: 10, display: 'grid', gap: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{op.full_name}</div>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${weekDays.length}, 1fr)`, gap: 4 }}>
                {weekDays.map((d) => {
                  const k = cellKey(op.id, d.date);
                  const r = p.cell.get(k);
                  const s = r?.shift_type_id ? p.shiftBy.get(r.shift_type_id) : undefined;
                  const a = r?.area_code_id ? p.areaBy.get(r.area_code_id) : undefined;
                  const sb = p.standbyMap.get(k);
                  const vis = resolveMobileCellVisual(s, a);
                  const { effShift, isOffArea } = vis;
                  const cellShort = a?.code ?? (effShift && !effShift.is_off ? DEFAULT_STATION_CODE : formatShiftCode(effShift?.code) || '—');
                  return (
                    <button
                      type="button"
                      key={d.date}
                      disabled={!p.canEdit}
                      onClick={() => { if (p.canEdit) p.onCellTap(op.id, d.date); }}
                      className={`mobile-week-cell ${vis.isWorking ? 'is-work' : 'is-off'}${sb ? ' is-standby' : ''}${isOffArea ? ' cell-leave' : ''}`}
                      style={{ ...shiftAccentVars(vis), cursor: p.canEdit ? 'pointer' : 'default' }}
                    >
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>{d.dowLabel} {d.dayNum}</span>
                      <span>{cellShort}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. MONTHLY CALENDAR VIEW */}
      {view === 'month' && (
        <div style={{ display: 'grid', gap: 10 }}>
          <div
            className="card"
            style={{
              padding: 8,
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              gap: 4,
            }}
          >
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => (
              <div key={i} style={{ textAlign: 'center', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', padding: 4 }}>
                {w}
              </div>
            ))}
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <div key={`b${i}`} />
            ))}
            {p.days.map((d) => {
              const isSel = d.date === activeDate;
              let dutyCnt = 0;
              let sbCnt = 0;
              for (const op of p.operators) {
                const k = cellKey(op.id, d.date);
                const r = p.cell.get(k);
                const s = r?.shift_type_id ? p.shiftBy.get(r.shift_type_id) : undefined;
                const a = r?.area_code_id ? p.areaBy.get(r.area_code_id) : undefined;
                if (s && !s.is_off && !isOffPartnerArea(a)) dutyCnt += 1;
                if (p.standbyMap.has(k)) sbCnt += 1;
              }
              return (
                <button
                  key={d.date}
                  onClick={() => setSelectedDate(d.date)}
                  style={{
                    minHeight: 46,
                    borderRadius: 8,
                    border: isSel ? '2px solid var(--accent)' : '1px solid var(--border-light)',
                    background: d.date === p.today ? 'var(--info-bg)' : 'var(--surface)',
                    color: 'var(--text)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 2,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>{d.dayNum}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {dutyCnt}d{sbCnt ? ` · ${sbCnt} SB` : ''}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ fontWeight: 700, fontSize: 13.5 }}>Assignments for {formatShortDayDate(activeDate)}</div>
          <div className="card mobile-roster-list">
            {p.operators.map((op) => {
              const k = cellKey(op.id, activeDate);
              const r = p.cell.get(k);
              const s = r?.shift_type_id ? p.shiftBy.get(r.shift_type_id) : undefined;
              const a = r?.area_code_id ? p.areaBy.get(r.area_code_id) : undefined;
              const sb = p.standbyMap.get(k);
              const vis = resolveMobileCellVisual(s, a);
              const { effShift, isOffArea } = vis;
              const pillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: '—' });
              return (
                <div
                  key={op.id}
                  className={`mobile-roster-row${sb ? ' is-standby' : ''}`}
                >
                  <span style={{ fontWeight: 600, fontSize: 13.5 }} className="truncate">{op.full_name}</span>
                  <div className="mobile-roster-row-actions">
                    {sb && <Badge tone="violet" size="sm">{sb.standby_type}</Badge>}
                    <button
                      type="button"
                      disabled={!p.canEdit}
                      onClick={() => { if (p.canEdit) p.onCellTap(op.id, activeDate); }}
                      className={`mobile-shift-pill ${vis.isWorking ? 'is-work' : 'is-off'}${isOffArea ? ' cell-leave' : ''}`}
                      style={{ ...shiftAccentVars(vis), cursor: p.canEdit ? 'pointer' : 'default' }}
                    >
                      {pillLabel}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. OPERATOR TIMELINE VIEW */}
      {view === 'timeline' && (
        <div style={{ display: 'grid', gap: 8 }}>
          <select
            className="input"
            aria-label="Select operator for timeline"
            value={activeOpId}
            onChange={(e) => setSelectedOpId(e.target.value)}
          >
            {p.operators.map((o) => (
              <option key={o.id} value={o.id}>
                {o.full_name}
                {o.id === p.operatorId ? ' (Me)' : ''}
              </option>
            ))}
          </select>

          {activeOpId && (
            <div className="card mobile-roster-list">
              {p.days.map((d) => {
                const k = cellKey(activeOpId, d.date);
                const r = p.cell.get(k);
                const s = r?.shift_type_id ? p.shiftBy.get(r.shift_type_id) : undefined;
                const a = r?.area_code_id ? p.areaBy.get(r.area_code_id) : undefined;
                const sb = p.standbyMap.get(k);
                const op = p.operators.find((o) => o.id === activeOpId)!;
                const vis = resolveMobileCellVisual(s, a);
                const { effShift, isOffArea } = vis;
                const pillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: p.canEdit ? 'Assign' : '—' });

                return (
                  <div
                    key={d.date}
                    className={`mobile-roster-row${sb ? ' is-standby' : ''}`}
                    style={d.date === p.today ? { boxShadow: 'inset 3px 0 0 0 var(--accent)' } : undefined}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>
                        {formatShortDayDate(d.date)}
                      </div>
                      {effShift?.description && (
                        <div className="text-secondary-xs truncate">{effShift.description}</div>
                      )}
                    </div>
                    <div className="mobile-roster-row-actions">
                      {sb && <Badge tone="violet" size="sm">{sb.standby_type}</Badge>}
                      <button
                        type="button"
                        disabled={!p.canEdit}
                        className={`mobile-shift-pill ${vis.isWorking ? 'is-work' : 'is-off'}${isOffArea ? ' cell-leave' : ''}`}
                        onClick={() => { if (p.canEdit) p.onCellTap(activeOpId, d.date); }}
                        style={{ ...shiftAccentVars(vis), cursor: p.canEdit ? 'pointer' : 'default' }}
                      >
                        {pillLabel}
                      </button>
                      {p.canEdit && op && (
                        <button
                          type="button"
                          className="mobile-row-menu-btn"
                          aria-label={`Actions for ${op.full_name} on ${d.date}`}
                          onClick={(e) => p.onCellMenu(op, d.date, { clientX: e.clientX, clientY: e.clientY })}
                        >
                          ⋯
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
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
            <div key={s.id} className="row-between" style={{ gap: 10, padding: '4px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span
                style={{
                  background: s.background_color,
                  color: s.text_color,
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  padding: '3px 10px',
                  fontWeight: 700,
                  fontSize: 12.5,
                }}
              >
                {formatShiftCode(s.code)}
              </span>
              <span className="text-secondary-sm" style={{ flex: 1, textAlign: 'right' }}>
                {s.description || (s.is_off ? 'Rest / Off' : `${s.duration_hours}h shift`)}
              </span>
            </div>
          ))}
        </div>
      </SlideOver>
    </div>
  );
}
