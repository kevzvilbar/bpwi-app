'use client';

import type { AccomplishmentEntry, AccomplishmentReportRow } from '@/lib/accomplishment-form';
import {
  describeShiftWindowSummary,
  resolveShiftScheduleTimes,
  type ShiftReportWindow,
} from '@/lib/accomplishment-shift-window';
import { formatShortDayDate } from '@/lib/date';
import AccomplishmentFormSheet from '@/components/AccomplishmentFormSheet';
import AccomplishmentEntryEditor from '@/components/AccomplishmentEntryEditor';
import { SampleBadge } from '@/components/SampleBadge';
import { Badge, DatePickerButton } from '@/components/ui';
import type { LogReviewState } from '@/lib/accomplishment-log-review';
import type { HeadOption, ShiftOption } from './accomplishment-types';

type Props = {
  today: string;
  reportDate: string;
  shiftTypeId: string;
  activeShift: ShiftOption | null;
  activeWindow: ShiftReportWindow;
  autoShiftHint: string | null;
  shifts: ShiftOption[];
  heads: HeadOption[];
  headById: Map<string, HeadOption>;
  assignedHeadId: string;
  preparedName: string;
  preparedTitle: string;
  preparedSig: string | null;
  entries: AccomplishmentEntry[];
  editingId: string | null;
  activeReportForMy: AccomplishmentReportRow | null;
  isLocked: boolean;
  busy: boolean;
  showPreview: boolean;
  sampleOnlyReport: boolean;
  canLogSample?: boolean;
  isSample: boolean;
  onChangeDate: (nextDate: string) => void;
  onChangeShift: (nextShiftId: string) => void;
  onChangeAssignedHead: (id: string) => void;
  onChangePreparedName: (name: string) => void;
  onChangePreparedTitle: (title: string) => void;
  onOpenSignatureModal: () => void;
  onClearPreparedSig: () => void;
  onToggleSample: (next: boolean) => void;
  onPullActivities: () => void;
  onAddEntry: () => void;
  onUpdateEntry: (idx: number, patch: Partial<AccomplishmentEntry>) => void;
  onRemoveEntry: (idx: number) => void;
  onTogglePreview: () => void;
  onSaveReport: (status: 'draft' | 'submitted') => void;
  /** Review state of the log behind each row, and why the report cannot be sent yet (flagged logs). */
  logStates?: ReadonlyMap<string, LogReviewState>;
  sendBlockReason?: string | null;
};

export default function MyShiftReportPanel(p: Props) {
  return (
    <div className="u-display-grid-gap-12px">
      <div className="no-print card mobile-toolbar-compact u-f0bc706">
        {p.activeReportForMy?.status === 'returned' && p.activeReportForMy.head_remarks && (
          <div style={{ padding: '8px 12px', borderRadius: 6, background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', color: 'var(--danger-fg)', fontSize: 12.5 }}>
            <strong>Returned by Head:</strong> {p.activeReportForMy.head_remarks}
          </div>
        )}

        <div className="report-meta-grid--structured">
          <div className="field-label report-meta-span-3 u-font-size-12px">
            <span>Report Date</span>
            <DatePickerButton
              value={p.reportDate}
              today={p.today}
              showYear
              ariaLabel="Report Date"
              className="date-picker-input"
              onChange={(next) => {
                if (next) p.onChangeDate(next);
              }}
            />
          </div>

          <label className="field-label report-meta-span-4 u-font-size-12px">
            Shift
            <select
              className="input"
              value={p.shiftTypeId}
              disabled={p.busy}
              onChange={(e) => p.onChangeShift(e.target.value)}
            >
              <option value="">Full calendar day</option>
              {p.shifts.map((s) => {
                const t = resolveShiftScheduleTimes(s);
                const detail = t
                  ? s.description && !s.description.includes(t.startLabel12)
                    ? `${s.description} (${t.timeRangeLabel})`
                    : t.timeRangeLabel
                  : s.description;
                return (
                  <option key={s.id} value={s.id}>
                    {s.code}{detail ? ` · ${detail}` : ''}
                  </option>
                );
              })}
            </select>
          </label>

          <label className="field-label report-meta-span-5 u-font-size-12px">
            Assigned Department Head *
            <select
              className="input"
              value={p.assignedHeadId}
              disabled={p.isLocked}
              onChange={(e) => p.onChangeAssignedHead(e.target.value)}
            >
              <option value="">— Select Head —</option>
              {p.heads.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.full_name ?? h.id}{h.job_title ? ` (${h.job_title})` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="field-label report-meta-span-6 u-font-size-12px">
            Prepared By
            <input
              className="input"
              value={p.preparedName}
              disabled={p.isLocked}
              onChange={(e) => p.onChangePreparedName(e.target.value)}
            />
          </label>

          <label className="field-label report-meta-span-6 u-font-size-12px">
            Designation / Title
            <input
              className="input"
              value={p.preparedTitle}
              disabled={p.isLocked}
              onChange={(e) => p.onChangePreparedTitle(e.target.value)}
            />
          </label>

          <div className="report-meta-span-12 report-sig-strip">
            <div className="row-wrap u-align-items-center-gap-8px">
              <span className="u-font-size-12px-font-weight-700">
                {p.isLocked ? 'Prepared Signature' : 'Prepared Signature (Profile, Optional)'}
              </span>
              {(p.isLocked ? (p.activeReportForMy?.prepared_signature_data ?? null) : p.preparedSig) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={(p.isLocked ? p.activeReportForMy?.prepared_signature_data : p.preparedSig) ?? ''}
                  alt="Prepared signature"
                  className="report-sig-thumb"
                />
              ) : (
                <span className="text-secondary-xs">Not attached · uses printed name</span>
              )}
            </div>
            {!p.isLocked && (
              <div className="row-wrap u-gap-6px">
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={p.onOpenSignatureModal}
                >
                  {p.preparedSig ? 'Change Signature' : '+ Attach Signature'}
                </button>
                {p.preparedSig && (
                  <button
                    type="button"
                    className="btn btn-xs btn-danger-soft"
                    onClick={p.onClearPreparedSig}
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {p.sampleOnlyReport ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', padding: '7px 10px', borderRadius: 6, background: 'var(--warn-bg)', color: 'var(--warn-fg)', border: '1px solid var(--warn-border)', fontSize: 12, fontWeight: 600 }}>
            <span>Sample mode only — department head reports auto-delete in 24h (real accomplishment reports are submitted by operators or admins).</span>
            {p.activeReportForMy?.is_sample && <SampleBadge expiresAt={p.activeReportForMy.sample_expires_at} />}
          </div>
        ) : p.canLogSample && (
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', padding: '7px 10px', borderRadius: 6, background: 'var(--warn-bg)', color: 'var(--warn-fg)', border: '1px solid var(--warn-border)', fontSize: 12, fontWeight: 600, cursor: p.editingId || p.isLocked ? 'default' : 'pointer' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={p.isSample}
                disabled={Boolean(p.editingId) || p.isLocked}
                onChange={(e) => p.onToggleSample(e.target.checked)}
              />
              <span>Log as sample (auto-deletes in 24h)</span>
            </span>
            {p.activeReportForMy?.is_sample && <SampleBadge expiresAt={p.activeReportForMy.sample_expires_at} />}
          </label>
        )}

        <div className="text-secondary-xs">
          <strong>Shift Window:</strong> {describeShiftWindowSummary(p.activeWindow)}
          {p.autoShiftHint ? ` · ${p.autoShiftHint}` : ''}
        </div>

        <div className="row-between-wrap u-gap-8px">
          <div className="row-xs u-gap-8px">
            <strong className="u-font-size-13px">Activity Entries</strong>
            <Badge tone="neutral" size="sm">{p.entries.length}</Badge>
          </div>
          <div className="mobile-action-grid">
            <button type="button" className="btn btn-sm" disabled={p.busy || p.isLocked} onClick={p.onPullActivities}>
              {p.activeWindow.mode === 'shift_window' && p.activeWindow.isOvernight
                ? `Load Shift Activities (${formatShortDayDate(p.reportDate)} – ${formatShortDayDate(p.activeWindow.endDate)})`
                : `Load Logged Activities (${formatShortDayDate(p.reportDate)})`}
            </button>
            <button
              type="button"
              className="btn btn-add btn-sm"
              disabled={p.isLocked}
              onClick={p.onAddEntry}
            >
              + Add Row
            </button>
          </div>
        </div>

        <AccomplishmentEntryEditor
          entries={p.entries}
          isLocked={p.isLocked}
          onUpdate={p.onUpdateEntry}
          onRemove={p.onRemoveEntry}
          logStates={p.logStates}
        />

        <div className="report-editor-footer">
          <button type="button" className="btn" onClick={p.onTogglePreview}>
            {p.showPreview ? 'Hide Form Preview' : 'Show Official Form Preview'}
          </button>

          {p.sendBlockReason && !p.isLocked && (
            <div role="alert" className="acc-send-block">
              <strong>Can&apos;t send yet.</strong> {p.sendBlockReason} The report updates itself from the corrected log.
            </div>
          )}
          <div className="mobile-action-grid">
            <button type="button" className="btn" disabled={p.busy || p.isLocked} onClick={() => p.onSaveReport('draft')}>
              Save Draft
            </button>
            <button type="button" className="btn btn-primary" disabled={p.busy || p.isLocked || Boolean(p.sendBlockReason)} title={p.sendBlockReason ?? undefined} onClick={() => p.onSaveReport('submitted')}>
              {p.activeReportForMy?.status === 'submitted' ? 'Update & Re-send to Head' : 'Send to Assigned Head'}
            </button>
          </div>
        </div>
      </div>

      {p.showPreview && (
        <AccomplishmentFormSheet
          reportDate={p.reportDate}
          shift={p.activeShift}
          entries={p.entries}
          preparedByName={p.preparedName}
          preparedByTitle={p.preparedTitle}
          preparedSignatureUrl={
            p.activeReportForMy && p.activeReportForMy.status !== 'draft' && p.activeReportForMy.status !== 'returned'
              ? (p.activeReportForMy.prepared_signature_data ?? null)
              : p.preparedSig
          }
          checkedByName={
            p.activeReportForMy?.checked_by_name ||
            (p.activeReportForMy?.status === 'checked' && p.activeReportForMy.checked_by
              ? p.headById.get(p.activeReportForMy.checked_by)?.full_name
              : null)
          }
          checkedByTitle={
            p.activeReportForMy?.checked_by_title ||
            (p.activeReportForMy?.status === 'checked' && p.activeReportForMy.checked_by
              ? p.headById.get(p.activeReportForMy.checked_by)?.job_title
              : null)
          }
          checkedSignatureUrl={
            p.activeReportForMy?.status === 'checked' ? p.activeReportForMy?.checked_signature_data : null
          }
          status={p.activeReportForMy?.status}
          submittedAt={p.activeReportForMy?.submitted_at}
          checkedAt={p.activeReportForMy?.checked_at}
          isSample={Boolean(p.editingId ? p.activeReportForMy?.is_sample : p.isSample)}
        />
      )}
    </div>
  );
}
