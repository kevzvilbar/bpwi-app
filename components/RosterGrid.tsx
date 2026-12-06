'use client';

import { useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import {
  cellKey,
  findOffShift,
  formatRosterCellLabel,
  formatShiftCode,
  isCellInRect,
  isHolidayArea,
  isLeaveArea,
  isRestArea,
  resolveShiftAccentColors,
  type Area,
  type CopiedScheduleBlock,
  type GridRect,
  type HolidayItem,
  type Op,
  type PendingCellEntry,
  type RosterDay,
  type RosterDragBatch,
  type Row,
  type Shift,
  type Standby,
  type ToolMode,
} from '@/lib/roster-helpers';

interface RosterGridProps {
  monthLabel: string;
  today: string;
  density?: 'compact' | 'comfortable';
  showTotals?: boolean;
  days: RosterDay[];
  dayOffset?: number;
  allDays?: RosterDay[];
  operators: Op[];
  totalOperatorsCount: number;
  operatorId?: string | null;
  canEdit: boolean;
  canOperate: boolean;
  mode: ToolMode;
  copyStep: 'select' | 'paste';
  copiedBlock: CopiedScheduleBlock | null;
  copySelection: GridRect | null;
  cell: Map<string, Row>;
  pendingMap: Map<string, PendingCellEntry>;
  standbyMap: Map<string, Standby>;
  shiftBy: Map<string, Shift>;
  areaBy: Map<string, Area>;
  pmByCell: Map<string, { titles: string[]; warn: boolean }>;
  holidayByDate: Map<string, HolidayItem>;
  dailyWorkingCounts: number[];
  dragRef: MutableRefObject<RosterDragBatch | null>;
  onApplyBrushLocal: (opId: string, date: string) => void;
  onActivateCell: (opId: string, date: string) => void;
  onStartCopySelection: (rIdx: number, cIdx: number) => void;
  onUpdateCopySelection: (rIdx: number, cIdx: number) => void;
  onPasteBlockAt: (rIdx: number, cIdx: number) => void;
  onClearCell: (opId: string, date: string) => void;
  onCopyCell: (opId: string, date: string) => void;
  onPasteCell: (opId: string, date: string) => void;
  onOpenContextMenu: (menu: { x: number; y: number; opId: string; opName: string; date: string }) => void;
}

export default function RosterGrid(p: RosterGridProps) {
  const [focused, setFocused] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [pasteOrigin, setPasteOrigin] = useState<{ r: number; c: number } | null>(null);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gridRef = useRef<HTMLTableElement | null>(null);
  const offShift = useMemo(() => findOffShift(Array.from(p.shiftBy.values())), [p.shiftBy]);
  const pastePreviewRect: GridRect | null =
    p.mode === 'copy' && p.copyStep === 'paste' && p.copiedBlock && pasteOrigin
      ? {
          startR: pasteOrigin.r,
          startC: pasteOrigin.c,
          endR: pasteOrigin.r + p.copiedBlock.rows - 1,
          endC: pasteOrigin.c + p.copiedBlock.cols - 1,
        }
      : null;

  function handleCellKeyDown(e: React.KeyboardEvent<HTMLTableCellElement>, rIdx: number, cIdx: number, op: Op, date: string) {
    const maxR = p.operators.length - 1;
    const maxC = p.days.length - 1;
    let nr = rIdx;
    let nc = cIdx;
    if (e.key === 'ArrowRight') nc = Math.min(maxC, cIdx + 1);
    else if (e.key === 'ArrowLeft') nc = Math.max(0, cIdx - 1);
    else if (e.key === 'ArrowDown') nr = Math.min(maxR, rIdx + 1);
    else if (e.key === 'ArrowUp') nr = Math.max(0, rIdx - 1);
    else if (p.canOperate && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      p.onActivateCell(op.id, date);
      return;
    } else if (p.canOperate && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      p.onClearCell(op.id, date);
      return;
    } else if (p.canOperate && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      p.onCopyCell(op.id, date);
      return;
    } else if (p.canOperate && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      p.onPasteCell(op.id, date);
      return;
    } else if (p.canOperate && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      p.onOpenContextMenu({ x: rect.left, y: rect.bottom + 2, opId: op.id, opName: op.full_name, date });
      return;
    } else {
      return;
    }

    e.preventDefault();
    setFocused({ r: nr, c: nc });
    const nextTd = gridRef.current?.querySelector<HTMLTableCellElement>(`td[data-rc="${nr}-${nc}"]`);
    nextTd?.focus();
  }

  return (
    <>
      {/* Print-only header */}
      <div
        className="print-only"
        style={{
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
          paddingBottom: 6,
          borderBottom: '1px solid #475569',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bpwi-logo.svg" alt="BPWI Logo" style={{ width: 34, height: 26, objectFit: 'contain' }} />
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>
              BP Waterworks, Inc. — Operations &amp; Plant Schedule
            </div>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#334155' }}>
              {p.monthLabel}
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Spreadsheet Schedule Table (> 1024px only) */}
      <div
        className="schedule-container desktop-only-grid"
        style={{
          overflow: 'auto',
          maxHeight: '78vh',
          background: 'var(--surface)',
          borderRadius: 12,
          border: '1px solid var(--border-light)',
          boxShadow: 'var(--shadow-sm)',
          touchAction: 'pan-x pan-y pinch-zoom',
        }}
      >
        <table
          ref={gridRef}
          className={`schedule-table${p.density === 'compact' ? ' is-compact' : ''}${p.showTotals ? '' : ' hide-totals'}`}
          role="grid"
          aria-label={`Monthly schedule for ${p.monthLabel}`}
        >
          <thead>
            <tr style={{ height: 28 }}>
              <th rowSpan={2} className="sticky-corner-idx" style={{ background: 'var(--header-bg)', color: 'rgba(248, 250, 252, 0.85)', width: 36, minWidth: 36, textAlign: 'center' }}>
                #
              </th>
              <th rowSpan={2} className="sticky-corner-name" title={`Operator (${p.operators.length})`} style={{ background: 'var(--header-bg)', color: 'var(--header-fg)', minWidth: 165, maxWidth: 205, padding: '4px 8px', textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Operator ({p.operators.length})
              </th>
              <th
                colSpan={p.days.length}
                className="sticky-header-month"
                style={{ background: 'var(--header-bg)', color: 'var(--header-fg)', padding: '4px 8px', textAlign: 'left', fontSize: 12, letterSpacing: '0.03em', textTransform: 'uppercase' }}
              >
                {/* Sticks just right of the operator column so the month stays readable while scrolling the days */}
                <span style={{ position: 'sticky', left: 212, display: 'inline-block' }}>{p.monthLabel}</span>
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-duty roster-total-col" style={{ background: 'var(--header-bg)', color: 'var(--header-fg)', width: 42, minWidth: 42, textAlign: 'center' }}>
                Duty
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-oc roster-total-col" style={{ background: '#4c1d95', color: '#f5f3ff', width: 42, minWidth: 42, textAlign: 'center' }}>
                OC
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-hours roster-total-col" style={{ background: 'var(--header-bg)', color: 'var(--header-fg)', width: 42, minWidth: 42, textAlign: 'center' }}>
                Hrs
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-off roster-total-col" style={{ background: 'var(--header-bg)', color: 'rgba(248, 250, 252, 0.85)', width: 42, minWidth: 42, textAlign: 'center' }}>
                Off
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-leaves roster-total-col" style={{ background: 'var(--header-bg)', color: '#fde68a', width: 42, minWidth: 42, textAlign: 'center' }}>
                Lvs
              </th>
            </tr>

            <tr>
              {p.days.map((d) => {
                const isToday = d.date === p.today;
                const hol = p.holidayByDate.get(d.date);
                return (
                  <th
                    key={d.date}
                    className="sticky-header-days"
                    title={hol ? `${hol.name} (${hol.holiday_type.replace(/_/g, ' ')})` : undefined}
                    style={{
                      background: isToday
                        ? '#0f6e8c'
                        : hol
                          ? hol.holiday_type === 'regular'
                            ? '#9f1239'
                            : '#92400e'
                          : d.isWeekend
                            ? 'var(--surface-muted)'
                            : 'var(--header-bg)',
                      color: isToday || hol ? '#ffffff' : d.isWeekend ? 'var(--text)' : 'var(--header-fg)',
                      minWidth: 58,
                      padding: '3px 4px',
                      textAlign: 'center',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <div style={{ lineHeight: 1.15, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
                      <span>{d.dayNum}</span>
                      {hol && (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-label="Holiday" style={{ color: '#fde68a', flexShrink: 0 }}>
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      )}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 500, opacity: 0.9 }}>{d.dowLabel}</div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody onPointerLeave={() => setPasteOrigin(null)}>
            {p.operators.length === 0 ? (
              <tr>
                <td colSpan={p.days.length + (p.showTotals ? 7 : 2)} style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)', background: 'var(--surface)' }}>
                  No operators found{p.totalOperatorsCount === 0 ? '. Import data or add operators under Operators & Setup.' : '.'}
                </td>
              </tr>
            ) : (
              p.operators.map((o, rIdx) => {
                let duty = 0;
                let ocCount = 0;
                let hrs = 0;
                let off = 0;
                let leaves = 0;
                for (const md of p.allDays ?? p.days) {
                  const mk = cellKey(o.id, md.date);
                  const mr = p.cell.get(mk);
                  const mp = p.pendingMap.get(mk);
                  const mShiftId = mp ? (mp.action === 'delete' ? null : (mp.shift_type_id ?? mr?.shift_type_id)) : mr?.shift_type_id;
                  const mAreaId = mp ? (mp.action === 'delete' ? null : (mp.area_code_id ?? mr?.area_code_id)) : mr?.area_code_id;
                  const ms = mShiftId ? p.shiftBy.get(mShiftId) : undefined;
                  const ma = mAreaId ? p.areaBy.get(mAreaId) : undefined;
                  const mliveSb = p.standbyMap.get(mk);
                  const msb = mp && mp.standby_type !== undefined
                    ? (mp.standby_type ? { standby_type: mp.standby_type } : undefined)
                    : mliveSb;
                  const misLeave = isLeaveArea(ma);
                  const misRest = isRestArea(ma);
                  const misHoliday = isHolidayArea(ma);
                  const misOffArea = misLeave || misRest || misHoliday;
                  const meffShift = misOffArea ? (offShift ?? ms) : ms;
                  if (msb) ocCount += 1;
                  if (misLeave) leaves += 1;
                  if (misRest || misHoliday || meffShift?.is_off) off += 1;
                  else if (meffShift && !misLeave) duty += 1;
                  if (meffShift && !misOffArea) hrs += Number(meffShift.duration_hours ?? 0);
                }

                return (
                  <tr key={o.id} className="operator-row">
                    <td className="sticky-col-idx tabular-nums" style={{ background: 'var(--surface-muted)', color: 'var(--text-secondary)', textAlign: 'center', fontWeight: 600 }}>
                      {rIdx + 1}
                    </td>
                    <td
                      className="sticky-col-name"
                      title={o.position ? `${o.full_name} — ${o.position}` : o.full_name}
                      style={{
                        background: 'var(--surface)',
                        boxShadow: o.id === p.operatorId ? 'inset 0 0 0 999px rgba(3, 105, 161, 0.10)' : undefined,
                        padding: '4px 8px',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        maxWidth: 205,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      <div style={{ color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {o.full_name}
                        {o.id === p.operatorId && (
                          <span style={{ marginLeft: 5, fontWeight: 700, color: 'var(--accent)' }}>(Me)</span>
                        )}
                      </div>
                      {o.position && (
                        <div style={{ fontWeight: 400, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {o.position}
                        </div>
                      )}
                    </td>

                    {p.days.map((d, cIdx) => {
                      const fullCIdx = cIdx + (p.dayOffset ?? 0);
                      const k = cellKey(o.id, d.date);
                      const r = p.cell.get(k);
                      const pending = p.pendingMap.get(k);

                      const effShiftId = pending ? (pending.action === 'delete' ? null : (pending.shift_type_id ?? r?.shift_type_id)) : r?.shift_type_id;
                      const effAreaId = pending ? (pending.action === 'delete' ? null : (pending.area_code_id ?? r?.area_code_id)) : r?.area_code_id;
                      const s = effShiftId ? p.shiftBy.get(effShiftId) : undefined;
                      const a = effAreaId ? p.areaBy.get(effAreaId) : undefined;

                      const liveSb = p.standbyMap.get(k);
                      const sb = pending && pending.standby_type !== undefined
                        ? (pending.standby_type ? { standby_type: pending.standby_type } : undefined)
                        : liveSb;

                      const pm = p.pmByCell.get(k);

                      const isLeave = isLeaveArea(a);
                      const isRest = isRestArea(a);
                      const isHoliday = isHolidayArea(a);
                      const isOffArea = isLeave || isRest || isHoliday;
                      const effShift = isOffArea ? (offShift ?? s) : s;

                      const isWorkingCell = !isOffArea && Boolean(effShift && !effShift.is_off);
                      const isOffCell = isOffArea || Boolean(effShift?.is_off);
                      const shiftAccents = resolveShiftAccentColors(s);
                      const cellText = isOffArea || effShift || a
                        ? formatRosterCellLabel(isOffArea ? (offShift ?? s) : effShift, a, { sep: '·', emptyLabel: '' })
                        : '';
                      const classes = [
                        isWorkingCell ? 'roster-cell-work' : isOffCell ? 'roster-cell-off' : '',
                        isOffArea ? 'cell-leave' : '',
                        sb ? 'cell-oncall-active' : '',
                        pending ? 'cell-pending' : '',
                      ].filter(Boolean).join(' ');
                      const isFocused = focused.r === rIdx && focused.c === cIdx;
                      const isInCopySelect = p.mode === 'copy' && isCellInRect(rIdx, fullCIdx, p.copySelection);
                      const isPastePreview = p.mode === 'copy' && isCellInRect(rIdx, cIdx, pastePreviewRect);
                      const isCopiedSource = p.mode === 'copy' && Boolean(p.copiedBlock?.sourceKeys.has(k));
                      const copyOutline = isPastePreview
                        ? '2px solid var(--ok-fg)'
                        : isInCopySelect
                          ? '2px dashed var(--primary)'
                          : isCopiedSource
                            ? '2px dashed var(--accent)'
                            : d.date === p.today
                              ? '1.5px solid var(--accent)'
                              : undefined;
                      const copyShadow = isPastePreview
                        ? `${isWorkingCell ? 'inset 3.5px 0 0 0 var(--shift-accent-light, var(--accent)), ' : ''}inset 0 0 0 999px rgba(22, 163, 74, 0.22)`
                        : isInCopySelect
                          ? `${isWorkingCell ? 'inset 3.5px 0 0 0 var(--shift-accent-light, var(--accent)), ' : ''}inset 0 0 0 999px rgba(14, 165, 233, 0.22)`
                          : undefined;
                      const cellStyle: CSSProperties & {
                        '--shift-accent-light'?: string;
                        '--shift-accent-dark'?: string;
                      } = {
                        position: 'relative',
                        textAlign: 'center',
                        cursor: p.canOperate
                          ? p.mode === 'copy'
                            ? p.copyStep === 'paste' && p.copiedBlock
                              ? 'copy'
                              : 'crosshair'
                            : 'pointer'
                          : 'default',
                        height: 32,
                        padding: '0 4px',
                        whiteSpace: 'nowrap',
                        ...(isWorkingCell
                          ? {
                              '--shift-accent-light': shiftAccents.light,
                              '--shift-accent-dark': shiftAccents.dark,
                            }
                          : !isOffCell
                            ? {
                                background: d.isWeekend ? 'var(--surface-muted)' : 'var(--surface)',
                                color: 'var(--text-muted)',
                                fontWeight: 600,
                              }
                            : {}),
                        ...(copyShadow ? { boxShadow: copyShadow } : {}),
                        outline: copyOutline,
                        outlineOffset: copyOutline ? -2 : undefined,
                      };

                      return (
                        <td
                          key={d.date}
                          data-rc={`${rIdx}-${cIdx}`}
                          tabIndex={isFocused ? 0 : -1}
                          role="gridcell"
                          aria-label={`${o.full_name}, ${d.date}, ${effShift ? formatShiftCode(effShift.code) : 'No shift'}, ${cellText || 'none'}${sb ? `, Standby ${sb.standby_type}` : ''}${pending ? ' (Pending proposal)' : ''}`}
                          className={classes || undefined}
                          onFocus={() => setFocused({ r: rIdx, c: cIdx })}
                          onKeyDown={(e) => handleCellKeyDown(e, rIdx, cIdx, o, d.date)}
                          onPointerDown={(e) => {
                            if (!p.canOperate || (typeof e.button === 'number' && e.button !== 0)) return;
                            setFocused({ r: rIdx, c: cIdx });
                            if (p.mode === 'copy') {
                              if (p.copyStep === 'select' || !p.copiedBlock) {
                                p.onStartCopySelection(rIdx, fullCIdx);
                              } else {
                                p.onPasteBlockAt(rIdx, fullCIdx);
                              }
                              return;
                            }
                            if (p.mode === 'standby') {
                              p.onActivateCell(o.id, d.date);
                              return;
                            }
                            p.dragRef.current = { active: true, visited: new Set(), entries: [], upserts: [], deletes: [] };
                            p.onApplyBrushLocal(o.id, d.date);
                          }}
                          onPointerEnter={() => {
                            if (!p.canOperate) return;
                            if (p.mode === 'copy') {
                              if (p.copyStep === 'select' || !p.copiedBlock) {
                                p.onUpdateCopySelection(rIdx, fullCIdx);
                              } else {
                                setPasteOrigin({ r: rIdx, c: cIdx });
                              }
                              return;
                            }
                            if (p.dragRef.current?.active && p.mode !== 'standby') {
                              p.onApplyBrushLocal(o.id, d.date);
                            }
                          }}
                          onTouchStart={(e) => {
                            if (!p.canOperate) return;
                            const touch = e.touches[0];
                            longPressRef.current = setTimeout(() => {
                              p.onOpenContextMenu({ x: touch.clientX, y: touch.clientY, opId: o.id, opName: o.full_name, date: d.date });
                            }, 500);
                          }}
                          onTouchEnd={() => {
                            if (longPressRef.current) clearTimeout(longPressRef.current);
                          }}
                          onTouchMove={() => {
                            if (longPressRef.current) clearTimeout(longPressRef.current);
                          }}
                          onContextMenu={(e) => {
                            if (!p.canOperate) return;
                            e.preventDefault();
                            p.onOpenContextMenu({ x: e.clientX, y: e.clientY, opId: o.id, opName: o.full_name, date: d.date });
                          }}
                          title={[
                            `${o.full_name} • ${d.date}`,
                            pending ? `[Proposed: ${pending.isDraft ? 'Draft' : 'Pending Review'}]` : null,
                            effShift ? `${formatShiftCode(effShift.code)}${effShift.description ? ` (${effShift.description})` : ''}` : null,
                            cellText ? `Area: ${a?.name ?? cellText}` : null,
                            sb ? `Standby: ${sb.standby_type}` : null,
                            pm ? `PM: ${pm.titles.join(', ')}` : null,
                          ]
                            .filter(Boolean)
                            .join('\n')}
                          style={cellStyle}
                        >
                          {pending && <span className="pending-corner-mark" title="Pending proposed change" />}
                          {cellText}
                          {sb && <span className="oncall-dot" title={`Standby: ${sb.standby_type}`} />}
                          {pm && <span className={`pm-mark${pm.warn ? ' warn' : ''}`} />}
                        </td>
                      );
                    })}

                    <td className="sticky-col-duty roster-total-col tabular-nums" style={{ background: 'var(--surface)', color: 'var(--text)', textAlign: 'center', fontWeight: 700 }}>
                      {duty}
                    </td>
                    <td
                      className="sticky-col-oc roster-total-col tabular-nums"
                      style={{
                        background: 'var(--surface)',
                        boxShadow: ocCount ? 'inset 0 0 0 999px rgba(124, 58, 237, 0.14)' : undefined,
                        color: ocCount ? 'var(--violet)' : 'var(--text-muted)',
                        textAlign: 'center',
                        fontWeight: 700,
                      }}
                    >
                      {ocCount}
                    </td>
                    <td className="sticky-col-hours roster-total-col tabular-nums" style={{ background: 'var(--surface)', color: 'var(--text)', textAlign: 'center', fontWeight: 600 }}>
                      {hrs}
                    </td>
                    <td className="sticky-col-off roster-total-col tabular-nums" style={{ background: 'var(--surface)', textAlign: 'center', color: 'var(--text-secondary)' }}>
                      {off}
                    </td>
                    <td
                      className="sticky-col-leaves roster-total-col tabular-nums"
                      style={{
                        background: 'var(--surface)',
                        boxShadow: leaves ? 'inset 0 0 0 999px rgba(234, 179, 8, 0.16)' : undefined,
                        color: leaves ? 'var(--warn-fg)' : 'var(--text-muted)',
                        textAlign: 'center',
                        fontWeight: 700,
                      }}
                    >
                      {leaves}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>

          {p.operators.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2} className="sticky-col-idx" style={{ position: 'sticky', bottom: 0, zIndex: 30, background: 'var(--surface-muted)', color: 'var(--text)', padding: '5px 8px', fontWeight: 700, borderTop: '2px solid var(--border)' }}>
                  On Duty Count
                </td>
                {p.dailyWorkingCounts.map((cnt, idx) => (
                  <td
                    key={p.days[idx].date}
                    className="tabular-nums"
                    style={{
                      position: 'sticky',
                      bottom: 0,
                      zIndex: 20,
                      background: 'var(--surface-muted)',
                      textAlign: 'center',
                      fontWeight: 700,
                      color: cnt === 0 ? 'var(--text-muted)' : 'var(--text)',
                      borderTop: '2px solid var(--border)',
                      padding: '5px 2px',
                    }}
                  >
                    {cnt}
                  </td>
                ))}
                <td colSpan={5} className="roster-total-col" style={{ position: 'sticky', bottom: 0, right: 0, zIndex: 30, background: 'var(--surface-muted)', borderTop: '2px solid var(--border)' }} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Legend Strip */}
      <div className="no-print" style={{ marginTop: 8, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 14, height: 14, borderRadius: 3, background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'inset 3px 0 0 0 var(--accent)', display: 'inline-block' }} />
          Shift color bar = Working shift
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 8, height: 8, borderRadius: 999, background: 'var(--violet)', display: 'inline-block' }} />
          Violet dot = Standby (OC/DWP/ERP)
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span className="cell-leave" style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: 'var(--surface-muted)', border: '1px solid var(--border)', display: 'inline-block' }} />
          Muted / stripe = Off / Rest / Leave / Holiday
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--teal)', display: 'inline-block' }} />
          Teal / Rose dot = PM scheduled / overdue
        </span>
        <span>
          <b>FD</b> Field Ops (default) · <b>PL</b> Plant Ops · <b>WD</b> Water Delivery · <b>OC</b> On-Call · <b>DWP</b> Deep Well · <b>ERP</b> Electro-Mech · <b>Lvs</b> Leaves
        </span>
        {p.canOperate && <span>Tip: drag across cells to paint, use Copy &amp; Paste Mode to duplicate a shift or multi-day block, arrow keys + Enter for keyboard, right-click or long-press for menu.</span>}
      </div>
    </>
  );
}
