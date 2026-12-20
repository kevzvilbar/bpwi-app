'use client';

import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import type { ShiftTypeWindowInput } from '@/lib/accomplishment-shift-window';
import AccomplishmentFormSheet from '@/components/AccomplishmentFormSheet';
import AccomplishmentInboxList from '@/components/reports/AccomplishmentInboxList';
import { EmptyState, SegmentedTabs } from '@/components/ui';
import type { ReportsTabId } from '@/lib/navigation';
import { duplicateInfo } from '@/lib/accomplishment-duplicate-detect';

export interface InboxHeadLookup {
  full_name: string | null;
  job_title: string | null;
}

export interface AccomplishmentInboxPanelProps {
  inboxScope: 'mine' | 'org';
  onChangeScope: (scope: 'mine' | 'org') => void;
  inboxFilter: 'pending' | 'checked' | 'all';
  onChangeFilter: (filter: 'pending' | 'checked' | 'all') => void;
  pendingCount: number;
  inboxReports: AccomplishmentReportRow[];
  selectedInboxReport: AccomplishmentReportRow | null;
  headById: Map<string, InboxHeadLookup>;
  shiftsById?: Map<string, ShiftTypeWindowInput>;
  headRemarksInput: string;
  onChangeHeadRemarks: (value: string) => void;
  canReviewRole: boolean;
  canSubmitReport: boolean;
  hasProfileSignature?: boolean;
  onManageSignature?: () => void;
  busy: boolean;
  onSelectReport: (report: AccomplishmentReportRow) => void;
  onReviewReport: (report: AccomplishmentReportRow, decision: 'checked' | 'returned') => void;
  /** Why the selected report cannot be approved yet (logs not verified), or null. */
  approveBlockReason?: string | null;
  onSwitchTab: (tab: ReportsTabId) => void;
  onOpenBulkPrint?: () => void;
  /** Every loaded report (not just the filtered inbox) so duplicates are found whatever the filter. */
  allReports?: AccomplishmentReportRow[];
  /** Admins only: the database lets only admins delete other people's reports. */
  canDeleteDuplicate?: boolean;
  onDeleteDuplicate?: (report: AccomplishmentReportRow) => void;
  /** Admins only: clear all extra copies at once. */
  onDeleteDuplicates?: (reports: AccomplishmentReportRow[]) => void;
}

/** Head & Admin inbox view for reviewing, approving, or returning submitted BPEMS-F-002 reports. */
export default function AccomplishmentInboxPanel({
  inboxScope,
  onChangeScope,
  inboxFilter,
  onChangeFilter,
  pendingCount,
  inboxReports,
  selectedInboxReport,
  headById,
  shiftsById,
  headRemarksInput,
  onChangeHeadRemarks,
  canReviewRole,
  canSubmitReport,
  hasProfileSignature = false,
  onManageSignature,
  busy,
  onSelectReport,
  onReviewReport,
  approveBlockReason = null,
  onSwitchTab,
  onOpenBulkPrint,
  allReports = [],
  canDeleteDuplicate = false,
  onDeleteDuplicate,
  onDeleteDuplicates,
}: AccomplishmentInboxPanelProps) {
  const selectedDup = selectedInboxReport ? duplicateInfo(selectedInboxReport, allReports) : null;
  return (
    <div className="acc-inbox-panel">
      <div className="no-print acc-inbox-shell mobile-toolbar-compact">
        <div className="acc-inbox-topbar">
          <div className="acc-inbox-control-group">
            <span className="acc-inbox-control-label">Scope</span>
            <SegmentedTabs
              ariaLabel="Report inbox scope"
              size="sm"
              value={inboxScope}
              onChange={onChangeScope}
              items={[
                { id: 'mine', label: 'Assigned to Me' },
                { id: 'org', label: 'All Org' },
              ]}
            />
          </div>
          <span className="acc-inbox-divider" aria-hidden="true" />
          <div className="acc-inbox-control-group">
            <span className="acc-inbox-control-label">Status</span>
            <SegmentedTabs
              ariaLabel="Report status filter"
              size="sm"
              value={inboxFilter}
              onChange={onChangeFilter}
              items={[
                { id: 'pending', label: `Pending Review (${pendingCount})` },
                { id: 'checked', label: 'Checked' },
                { id: 'all', label: 'All Submitted' },
              ]}
            />
          </div>
          {onOpenBulkPrint && (
            <button
              type="button"
              className="btn btn-sm acc-inbox-bulk-btn"
              onClick={onOpenBulkPrint}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M4.5 5.5V2.5h7v3M4.5 11.5h7v2h-7v-2Z" strokeLinejoin="round" />
                <path d="M3.5 11.5H2.5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-1" strokeLinejoin="round" />
              </svg>
              Bulk Print Checked
            </button>
          )}
        </div>

        <div className="acc-inbox-body">
          {!inboxReports.length ? (
            <EmptyState
              minHeight={150}
              title={inboxFilter === 'pending' ? 'No reports pending review' : 'No accomplishment reports in this filter'}
              description="Switch to All Submitted to browse past shift reports or draft a BPEMS-F-002 report."
              action={(
                <div className="row-wrap u-justify-content-center">
                  {inboxFilter !== 'all' && (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => onChangeFilter('all')}>
                      All Submitted
                    </button>
                  )}
                  {canReviewRole && (
                    <button type="button" className="btn btn-sm" onClick={() => onSwitchTab('generate')}>
                      Generate Employee Report
                    </button>
                  )}
                  {canSubmitReport && (
                    <button type="button" className="btn btn-sm" onClick={() => onSwitchTab('my')}>
                      My Shift Report
                    </button>
                  )}
                </div>
              )}
            />
          ) : (
            <AccomplishmentInboxList
              reports={inboxReports}
              allReports={allReports}
              selectedId={selectedInboxReport?.id ?? null}
              headById={headById}
              shiftsById={shiftsById}
              canDelete={canDeleteDuplicate && Boolean(onDeleteDuplicate)}
              onSelect={onSelectReport}
              onDeleteDuplicate={(r) => onDeleteDuplicate?.(r)}
              onDeleteDuplicates={(rows) => onDeleteDuplicates?.(rows)}
            />
          )}
        </div>
      </div>

      {selectedInboxReport && (
        <>
          {selectedDup && (
            <div className="no-print acc-dup-alert" role="alert">
              <span className="acc-dup-alert-body">
                <strong>Duplicate report.</strong> {selectedDup.twins.length} other report
                {selectedDup.twins.length === 1 ? '' : 's'} exist for the same person, date and shift.{' '}
                {selectedDup.isSuggestedDelete
                  ? 'This is the extra copy: the other one has more progress or more rows.'
                  : 'This looks like the copy to keep; open the other one to delete it.'}
              </span>
              {canDeleteDuplicate && onDeleteDuplicate ? (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-soft"
                  disabled={busy}
                  onClick={() => onDeleteDuplicate(selectedInboxReport)}
                >
                  Delete this duplicate
                </button>
              ) : (
                <span className="u-color-var-text-muted">Only an admin can delete it.</span>
              )}
            </div>
          )}
          {canReviewRole ? (
            <div className="no-print acc-review-bar">
              <input
                className="input acc-review-input"
                placeholder="Head remarks / review note (optional)…"
                aria-label="Head remarks or review note"
                value={headRemarksInput}
                onChange={(e) => onChangeHeadRemarks(e.target.value)}
              />
              {approveBlockReason && selectedInboxReport.status !== 'checked' && (
                <div role="alert" className="acc-send-block">
                  <strong>Can&apos;t approve yet.</strong> {approveBlockReason}
                </div>
              )}
              <div className="acc-review-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  title={approveBlockReason ?? undefined}
                  disabled={busy || selectedInboxReport.status === 'checked' || Boolean(approveBlockReason)}
                  onClick={() => onReviewReport(selectedInboxReport, 'checked')}
                >
                  {selectedInboxReport.status === 'checked' ? '✓ Checked' : 'Check & Approve'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger-soft"
                  disabled={busy}
                  onClick={() => onReviewReport(selectedInboxReport, 'returned')}
                >
                  Return for Revision
                </button>
                {onManageSignature && selectedInboxReport.status !== 'checked' && (
                  <button type="button" className="btn btn-sm" onClick={onManageSignature}>
                    {hasProfileSignature ? 'My Signature (Saved)' : '+ Attach My Signature'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="no-print acc-readonly-note">
              Read-only view — only admins and department heads can check or return accomplishment reports.
            </div>
          )}

          <AccomplishmentFormSheet
            reportDate={selectedInboxReport.report_date}
            shift={selectedInboxReport.shift_type_id ? shiftsById?.get(selectedInboxReport.shift_type_id) ?? null : null}
            entries={selectedInboxReport.entries}
            preparedByName={selectedInboxReport.prepared_by_name}
            preparedByTitle={selectedInboxReport.prepared_by_title}
            preparedSignatureUrl={selectedInboxReport.prepared_signature_data}
            checkedByName={
              selectedInboxReport.checked_by_name ||
              (selectedInboxReport.status === 'checked' && selectedInboxReport.checked_by
                ? headById.get(selectedInboxReport.checked_by)?.full_name
                : null)
            }
            checkedByTitle={
              selectedInboxReport.checked_by_title ||
              (selectedInboxReport.status === 'checked' && selectedInboxReport.checked_by
                ? headById.get(selectedInboxReport.checked_by)?.job_title
                : null)
            }
            checkedSignatureUrl={selectedInboxReport.status === 'checked' ? selectedInboxReport.checked_signature_data : null}
            status={selectedInboxReport.status}
            submittedAt={selectedInboxReport.submitted_at}
            checkedAt={selectedInboxReport.checked_at}
            isSample={Boolean(selectedInboxReport.is_sample)}
          />
        </>
      )}
    </div>
  );
}
