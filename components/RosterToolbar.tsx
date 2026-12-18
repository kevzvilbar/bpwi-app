'use client';

import Link from 'next/link';
import { Badge, DropdownMenu, MonthPickerButton } from '@/components/ui';
import { formatShortDayDate } from '@/lib/date';
import type { ChangeRequestItem } from '@/lib/profile';
import {
  DEFAULT_STATION_CODE,
  findOffShift,
  formatShiftCode,
  isOffPartnerArea,
  resolveContrastTextColor,
  type Area,
  type CopiedScheduleBlock,
  type Shift,
  type ToolMode,
} from '@/lib/roster-helpers';

interface RosterToolbarProps {
  month: string;
  today: string;
  orgId: string;
  role: string;
  canEdit: boolean;
  canOperate: boolean;
  isPropose: boolean;
  hasLinkedOp: boolean;
  onlyMe: boolean;
  onToggleOnlyMe: () => void;
  search: string;
  onSearchChange: (v: string) => void;
  isPending: boolean;
  onGoMonth: (delta: number) => void;
  onSelectMonth: (month: string) => void;
  onGoToday: () => void;
  todayCoverage: { duty: number; sb: number; off: number; leave: number };
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  msg: string;
  editMode: boolean;
  onToggleEditMode: () => void;
  brushLabel: string;
  onExportCsv: () => void;
  onPrint: () => void;
  onOpenImport: () => void;
  showHint: boolean;
  onToggleHint: () => void;
  density: 'compact' | 'comfortable';
  onToggleDensity: () => void;
  showTotals: boolean;
  onToggleTotals: () => void;
  dayRange: 'all' | 'first' | 'second';
  onChangeDayRange: (v: 'all' | 'first' | 'second') => void;
  shifts: Shift[];
  areas: Area[];
  mode: ToolMode;
  setMode: (m: ToolMode) => void;
  copyStep: 'select' | 'paste';
  copiedBlock: CopiedScheduleBlock | null;
  onToggleCopyMode: () => void;
  onResetCopySource: () => void;
  shiftId: string | null;
  setShiftId: (id: string | null) => void;
  areaId: string | null;
  setAreaId: (id: string | null) => void;
  standbyType: 'OC' | 'DWP' | 'ERP';
  setStandbyType: (t: 'OC' | 'DWP' | 'ERP') => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  draftItems: ChangeRequestItem[];
  onDiscardDrafts: () => void;
}

export default function RosterToolbar(p: RosterToolbarProps) {
  return (
    <>
      <h1 className="sr-only">Plant Operations Monthly Schedule</h1>
      {/* Action & Filter Bar */}
      <div className="no-print card mobile-toolbar-compact desktop-only roster-toolbar">
        <div className="roster-month-nav">
          <button className="btn" onClick={() => p.onGoMonth(-1)} aria-label="Previous month">
            ‹
          </button>
          <MonthPickerButton value={p.month} onChange={p.onSelectMonth} ariaLabel="Select month" />
          <button className="btn" onClick={() => p.onGoMonth(1)} aria-label="Next month">
            ›
          </button>
          <button className="btn" onClick={p.onGoToday}>
            {p.isPending ? 'Loading…' : 'Today'}
          </button>
        </div>

        <input
          id="filterInput"
          type="search"
          aria-label="Filter operators"
          placeholder="Filter operator…"
          value={p.search}
          onChange={(e) => p.onSearchChange(e.target.value)}
          className="input roster-filter"
        />

        {p.hasLinkedOp && (
          <button
            type="button"
            className={`btn roster-only-me ${p.onlyMe ? 'btn-primary' : ''}`}
            aria-pressed={p.onlyMe}
            onClick={p.onToggleOnlyMe}
          >
            My Schedule
          </button>
        )}

        <div className="desktop-only roster-coverage">
          <strong className="u-color-var-text" title={p.today}>Today ({formatShortDayDate(p.today)}):</strong>
          <Badge tone="ok" size="sm">{p.todayCoverage.duty} On Duty</Badge>
          <Badge tone="violet" size="sm">{p.todayCoverage.sb} Standby</Badge>
          <Badge tone="neutral" size="sm">{p.todayCoverage.off} Off</Badge>
          <Badge tone="danger" size="sm">{p.todayCoverage.leave} Leave</Badge>
        </div>

        <span
          aria-live="polite"
          className={p.saveState === 'idle' ? 'sr-only' : 'roster-save'}
          data-state={p.saveState}
        >
          {p.saveState === 'saving' ? 'Saving…' : p.saveState === 'saved' ? 'Saved ✓' : p.saveState === 'error' ? 'Not saved' : ''}
        </span>

        {p.msg && (
          <span role="alert" className="roster-save-alert">
            {p.msg}
          </span>
        )}

        <div className="roster-actions">
          {p.isPropose && (
            <span
              className="mobile-only-block roster-mobile-brush"
            >
              Propose · needs approval
            </span>
          )}
          {p.canOperate && (
            <button
              type="button"
              className={`btn btn-sm${p.editMode ? ' btn-primary' : ''}`}
              onClick={p.onToggleEditMode}
              aria-pressed={p.editMode}
            >
              {p.editMode ? 'Done Editing' : p.isPropose ? 'Propose Changes' : 'Edit'}
            </button>
          )}
          <select
            aria-label="Visible roster days"
            className="btn btn-sm desktop-only"
            value={p.dayRange}
            onChange={(e) => p.onChangeDayRange(e.target.value as 'all' | 'first' | 'second')}
          >
            <option value="all">Full Month</option>
            <option value="first">Days 1–15</option>
            <option value="second">Days 16–End</option>
          </select>
          <button
            type="button"
            className="btn btn-sm desktop-only"
            aria-pressed={p.showTotals}
            onClick={p.onToggleTotals}
            title="Show or hide monthly summary columns"
          >
            {p.showTotals ? 'Hide Totals' : 'Show Totals'}
          </button>
          <button
            type="button"
            className="btn btn-sm desktop-only"
            onClick={p.onToggleDensity}
            title="Switch between compact and comfortable row height"
          >
            {p.density === 'compact' ? 'Compact' : 'Comfortable'}
          </button>
          {p.canOperate && (
            <button
              type="button"
              className={`btn btn-sm desktop-only${p.showHint ? ' btn-primary' : ''}`}
              aria-expanded={p.showHint}
              onClick={p.onToggleHint}
            >
              ? Tips
            </button>
          )}
          <DropdownMenu
            size="sm"
            className="desktop-only"
            label="Actions ▾"
            ariaLabel="Roster actions"
            items={[
              { id: 'export-csv', label: 'Export CSV', onSelect: p.onExportCsv },
              { id: 'print', label: 'Print Schedule', onSelect: p.onPrint },
              {
                id: 'import-json',
                label: 'Import JSON',
                onSelect: p.onOpenImport,
                hidden: p.role !== 'admin',
              },
            ]}
          />
        </div>
      </div>

      {!p.orgId && (
        <div
          className="no-print roster-setup-warning"
          role="status"
        >
          Your account is signed in and pending administrator activation / organization assignment.
        </div>
      )}

      {p.showHint && p.canOperate && (
        <div
          className="no-print roster-hint"
          role="note"
        >
          <span>
            <b>Quick tips:</b>{' '}
            {p.editMode
              ? (
                <>
                  Click or drag across cells to paint. Use keys <code>1–9</code> for shifts, <code>S</code> for standby, <code>E</code> to erase, arrow keys + Enter for keyboard editing, <code>Ctrl+Z</code> / <code>Ctrl+Y</code> to undo/redo, and right-click (or long-press on mobile) for standby &amp; bulk fill actions.
                </>
              )
              : (
                <>
                  Click <b>{p.isPropose ? 'Propose Changes' : 'Edit'}</b> to unlock shift painting, Copy &amp; Paste mode, and right-click standby / bulk fill actions. Use arrow keys to navigate the grid, <b>Show Totals</b> for monthly counts, and <b>Actions ▾</b> to export CSV or print.
                </>
              )}
          </span>
          <button type="button" className="btn btn-sm" onClick={p.onToggleHint}>
            Hide tips
          </button>
        </div>
      )}

      {/* Shift Legend (shown for viewers or when editing/printing) */}
      {(!p.canOperate || p.editMode) && (
        <div className="card desktop-only roster-legend">
          <strong className="roster-tool-label">Shift Legend:</strong>
          {p.shifts.map((s) => (
            <span key={s.id} className="roster-key-item">
              <span
                className="roster-shift-swatch" style={{ backgroundColor: s.background_color, color: s.text_color }}
              >
                {formatShiftCode(s.code)}
              </span>
              <span className="u-color-var-text-secondary">{s.description ?? (s.is_off ? 'Off' : 'Duty')}</span>
            </span>
          ))}
          <span className="u-color-var-text-secondary">· Duty cells without an area code show <b>{DEFAULT_STATION_CODE}</b></span>
        </div>
      )}

      {p.canOperate && p.editMode && <RosterPalette {...p} />}

      {p.canEdit && p.role === 'manager' && p.draftItems.length > 0 && (
        <div
          className="no-print card roster-drafts"
          role="status"
        >
          <span>
            <strong>Active Edit Window:</strong> edits now apply directly to the live schedule. You still have{' '}
            <b>{p.draftItems.length}</b> unsubmitted draft proposal item{p.draftItems.length === 1 ? '' : 's'} saved from before this window.
          </span>
          <div className="roster-draft-actions">
            <Link href="/requests" className="btn">
              View Requests
            </Link>
            <button
              type="button"
              className="btn"
              onClick={p.onDiscardDrafts}
            >
              Discard Drafts
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function RosterPalette(p: RosterToolbarProps) {
  const offShift = findOffShift(p.shifts);
  const primaryModeLabel = p.isPropose
    ? 'Propose Mode · Draft → Approval'
    : p.canEdit && p.role === 'manager'
      ? 'Direct Edit Mode · Live Window'
      : 'Direct Edit Mode';
  const modeTone = p.mode === 'copy' ? 'copy' : p.isPropose ? 'propose'
    : p.canEdit && p.role === 'manager' ? 'window' : 'direct';
  const modeTitle = p.mode === 'copy'
    ? 'Copy existing cell(s) or a multi-day block and paste onto any target date or operator'
    : p.isPropose
      ? 'Edits save as draft change requests for admin approval'
      : p.canEdit && p.role === 'manager'
        ? 'Admin edit window is active — changes save directly to the live schedule'
        : 'Changes save directly to the live schedule';
  return (
    <div className="no-print card roster-palette">
      <select
        aria-label="Roster edit mode"
        title={modeTitle}
        value={p.mode === 'copy' ? 'copy' : 'direct'}
        onChange={(e) => (e.target.value === 'copy' ? p.onToggleCopyMode() : p.setMode('paint'))}
        className="roster-mode" data-mode={modeTone}
      >
        <option value="direct" className="roster-mode-option">
          {primaryModeLabel}
        </option>
        <option value="copy" className="roster-mode-option">
          Copy &amp; Paste Mode
        </option>
      </select>

      <span
        className="roster-brush" data-copy={p.mode === 'copy'}
      >
        {p.mode === 'copy'
          ? (p.copiedBlock ? `Copied: ${p.copiedBlock.label}` : 'Select cells to copy')
          : `Brush: ${p.brushLabel}`}
      </span>
      {p.mode === 'copy' && p.copiedBlock && (
        <button
          type="button"
          className="btn roster-reset-copy"
          onClick={p.onResetCopySource}
        >
          Pick New Source
        </button>
      )}

      <span className="roster-tool-label">Shifts:</span>
      {p.shifts.map((s, i) => {
        const safeFg = s.is_off
          ? 'var(--text)'
          : resolveContrastTextColor(s.background_color, s.text_color);
        const btnBg = s.is_off ? 'var(--surface-muted)' : s.background_color;
        return (
          <button
            key={s.id}
            className="chip-btn"
            onClick={() => {
              p.setMode('paint');
              p.setShiftId(s.id);
            }}
            title={i < 9 ? `${s.description ?? formatShiftCode(s.code)} (Key ${i + 1})` : (s.description ?? '')}
            aria-pressed={p.mode === 'paint' && p.shiftId === s.id}
            style={{ backgroundColor: btnBg, color: safeFg }}
          >
            {formatShiftCode(s.code)}
          </button>
        );
      })}

      <span className="roster-separator" />
      <span className="roster-tool-label">Area / Leave:</span>
      <button
        className="chip-btn roster-no-area"
        onClick={() => {
          p.setMode('paint');
          p.setAreaId(null);
        }}
        aria-pressed={p.mode === 'paint' && p.areaId === null}
      >
        {DEFAULT_STATION_CODE} (default)
      </button>
      {p.areas.map((a) => {
        const isOffPartner = isOffPartnerArea(a);
        const areaBg = isOffPartner ? 'var(--surface-muted)' : a.background_color;
        const areaFg = isOffPartner
          ? 'var(--text)'
          : resolveContrastTextColor(a.background_color, a.text_color);
        return (
          <button
            key={a.id}
            onClick={() => {
              p.setMode('paint');
              p.setAreaId(a.id);
            }}
            title={
              isOffPartner
                ? `${a.name ?? a.code} (auto-paired with ${formatShiftCode(offShift?.code) || 'OFF'})`
                : (a.name ?? '')
            }
            className={isOffPartner ? 'cell-leave chip-btn roster-area' : 'chip-btn roster-area'}
            aria-pressed={p.mode === 'paint' && p.areaId === a.id}
            style={{ backgroundColor: areaBg, color: areaFg }}
          >
            {a.code}
          </button>
        );
      })}

      <span className="roster-separator" />
      <div className="roster-standby-tools">
        <button
          className="btn roster-standby"
          onClick={() => p.setMode(p.mode === 'standby' ? 'paint' : 'standby')}
          aria-pressed={p.mode === 'standby'}
        >
          Standby ({p.standbyType})
        </button>
        {p.mode === 'standby' && (
          <select
            aria-label="Standby type"
            value={p.standbyType}
            onChange={(e) => p.setStandbyType(e.target.value as 'OC' | 'DWP' | 'ERP')}
            className="roster-standby-type"
          >
            <option value="OC">OC · General</option>
            <option value="DWP">DWP · Deep Well</option>
            <option value="ERP">ERP · Electro-Mech</option>
          </select>
        )}
      </div>

      <button
        className="btn roster-erase"
        onClick={() => p.setMode(p.mode === 'erase' ? 'paint' : 'erase')}
        aria-pressed={p.mode === 'erase'}
      >
        Clear Cell
      </button>

      <span className="roster-separator roster-separator-light" />
      <button className="btn roster-history" onClick={p.onUndo} disabled={!p.canUndo} title="Undo (Ctrl+Z)">
        Undo
      </button>
      <button className="btn roster-history" onClick={p.onRedo} disabled={!p.canRedo} title="Redo (Ctrl+Y)">
        Redo
      </button>
      <div className="roster-tool-help">
        {p.mode === 'copy'
          ? p.copyStep === 'select' || !p.copiedBlock
            ? 'Copy & Paste mode (Step 1 — Copy): click or drag across existing cells to copy a single shift or multi-day block.'
            : `Copy & Paste mode (Step 2 — Paste): click any target cell to paste ${p.copiedBlock.label} (works across months, Ctrl+Z to undo), or click Pick New Source.`
          : p.mode === 'paint'
            ? `Paint mode: click or drag across cells to apply ${p.brushLabel}.`
            : p.mode === 'standby'
              ? `Standby mode: click a cell to toggle ${p.standbyType} standby status.`
              : 'Erase mode: click or drag across cells to clear shift assignments.'}
      </div>
    </div>
  );
}
