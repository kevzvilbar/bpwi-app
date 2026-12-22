'use client';

import Image from 'next/image';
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
      <div className="print-only roster-print">
        <div className="roster-print-brand">
          <Image src="/bpwi-logo.svg" alt="BPWI Logo" className="roster-print-logo" width={34} height={26} unoptimized loading="eager" />
          <div>
            <div className="roster-print-title">
              BP Waterworks, Inc. — Operations &amp; Plant Schedule
            </div>
            <div className="roster-print-month">
              {p.monthLabel}
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Spreadsheet Schedule Table (> 1024px only) */}
      <div className="schedule-container desktop-only-grid">
        <table
          ref={gridRef}
          className={`schedule-table${p.density === 'compact' ? ' is-compact' : ''}${p.showTotals ? '' : ' hide-totals'}`}
          data-tool={!p.canOperate ? 'view' : p.mode !== 'copy' ? 'edit' : p.copyStep === 'paste' && p.copiedBlock ? 'paste' : 'select'}
          role="grid"
          aria-label={`Monthly schedule for ${p.monthLabel}`}
        >
          <thead>
            <tr className="roster-head">
              <th rowSpan={2} className="sticky-corner-idx">
                #
              </th>
              <th rowSpan={2} className="sticky-corner-name" title={`Operator (${p.operators.length})`}>
                Operator ({p.operators.length})
              </th>
              <th
                colSpan={p.days.length}
                className="sticky-header-month"
              >
                {/* Sticks just right of the operator column so the month stays readable while scrolling the days */}
                <span className="roster-month-label">{p.monthLabel}</span>
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-duty roster-total-col">
                Duty
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-oc roster-total-col">
                OC
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-hours roster-total-col">
                Hrs
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-off roster-total-col">
                Off
              </th>
              <th rowSpan={2} className="sticky-corner-stat sticky-col-leaves roster-total-col">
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
                    data-day={isToday ? 'today' : hol ? (hol.holiday_type === 'regular' ? 'regular' : 'special') : d.isWeekend ? 'weekend' : undefined}
                  >
                    <div className="roster-day-number">
                      <span>{d.dayNum}</span>
                      {hol && (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-label="Holiday" className="roster-holiday-icon">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      )}
                    </div>
                    <div className="roster-weekday">{d.dowLabel}</div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody onPointerLeave={() => setPasteOrigin(null)}>
            {p.operators.length === 0 ? (
              <tr>
                <td colSpan={p.days.length + (p.showTotals ? 7 : 2)} className="roster-empty">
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
                    <td className="sticky-col-idx tabular-nums">
                      {rIdx + 1}
                    </td>
                    <td
                      className="sticky-col-name"
                      title={o.position ? `${o.full_name} — ${o.position}` : o.full_name}
                      data-self={o.id === p.operatorId}
                    >
                      <div className="roster-name">
                        {o.full_name}
                        {o.id === p.operatorId && (
                          <span className="roster-me">(Me)</span>
                        )}
                      </div>
                      {o.position && (
                        <div className="roster-position">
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
                      const highlight = isPastePreview ? 'paste' : isInCopySelect ? 'selection'
                        : isCopiedSource ? 'source' : d.date === p.today ? 'today' : undefined;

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
                          data-highlight={highlight}
                          data-empty={!isWorkingCell && !isOffCell ? (d.isWeekend ? 'weekend' : 'weekday') : undefined}
                          style={isWorkingCell ? {
                            '--shift-accent-light': shiftAccents.light,
                            '--shift-accent-dark': shiftAccents.dark,
                          } as CSSProperties : undefined}
                        >
                          {pending && <span className="pending-corner-mark" title="Pending proposed change" />}
                          {cellText}
                          {sb && <span className="oncall-dot" title={`Standby: ${sb.standby_type}`} />}
                          {pm && <span className={`pm-mark${pm.warn ? ' warn' : ''}`} />}
                        </td>
                      );
                    })}

                    <td className="sticky-col-duty roster-total-col tabular-nums">
                      {duty}
                    </td>
                    <td
                      className="sticky-col-oc roster-total-col tabular-nums"
                      data-active={Boolean(ocCount)}
                    >
                      {ocCount}
                    </td>
                    <td className="sticky-col-hours roster-total-col tabular-nums">
                      {hrs}
                    </td>
                    <td className="sticky-col-off roster-total-col tabular-nums">
                      {off}
                    </td>
                    <td
                      className="sticky-col-leaves roster-total-col tabular-nums"
                      data-active={Boolean(leaves)}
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
                <td colSpan={2} className="sticky-col-idx">
                  On Duty Count
                </td>
                {p.dailyWorkingCounts.map((cnt, idx) => (
                  <td
                    key={p.days[idx].date}
                    className="tabular-nums"
                    data-empty={cnt === 0}
                  >
                    {cnt}
                  </td>
                ))}
                <td colSpan={5} className="roster-total-col" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Legend Strip */}
      <div className="no-print roster-key">
        <span className="roster-key-item">
          <span className="roster-today-swatch" />
          Shift color bar = Working shift
        </span>
        <span className="roster-key-item">
          <span className="roster-standby-swatch" />
          Violet dot = Standby (OC/DWP/ERP)
        </span>
        <span className="roster-key-item">
          <span className="cell-leave roster-leave-swatch" />
          Muted / stripe = Off / Rest / Leave / Holiday
        </span>
        <span className="roster-key-item">
          <span className="roster-pending-swatch" />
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
