'use client';

import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import type { ShiftTypeWindowInput } from '@/lib/accomplishment-shift-window';
import AccomplishmentFormSheet from '@/components/AccomplishmentFormSheet';
import { SampleBadge } from '@/components/SampleBadge';
import { EmptyState, SegmentedTabs } from '@/components/ui';
import type { ReportsTabId } from '@/lib/navigation';
import { duplicateInfo, duplicateReportIds } from '@/lib/accomplishment-duplicate-detect';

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
  onSwitchTab: (tab: ReportsTabId) => void;
  onOpenBulkPrint?: () => void;
  /** Every loaded report (not just the filtered inbox) so duplicates are found whatever the filter. */
  allReports?: AccomplishmentReportRow[];
  /** Admins only: the database lets only admins delete other people's reports. */
  canDeleteDuplicate?: boolean;
  onDeleteDuplicate?: (report: AccomplishmentReportRow) => void;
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
  onSwitchTab,
  onOpenBulkPrint,
  allReports = [],
  canDeleteDuplicate = false,
  onDeleteDuplicate,
}: AccomplishmentInboxPanelProps) {
  const duplicateIds = duplicateReportIds(allReports);
  const selectedDup = selectedInboxReport ? duplicateInfo(selectedInboxReport, allReports) : null;
  return (
    <div className="u-display-grid-gap-12px">
      <div className="no-print card mobile-toolbar-compact u-8b82064">
        <div className="u-240e353">
          <div className="mobile-filter-pair">
            <span className="section-eyebrow">Scope</span>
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
          <div className="mobile-filter-pair">
            <span className="section-eyebrow">Status</span>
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
              className="btn btn-sm u-margin-left-auto"
              onClick={onOpenBulkPrint}
            >
              Bulk Print Checked
            </button>
          )}
        </div>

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
          <div className="u-180d237">
            {inboxReports.map((r) => {
              const isSel = selectedInboxReport?.id === r.id;
              const headName = r.assigned_head_id ? headById.get(r.assigned_head_id)?.full_name : null;
              const shiftCode = r.shift_type_id ? shiftsById?.get(r.shift_type_id)?.code : null;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectReport(r)}
                  className={`btn ${isSel ? 'btn-primary' : ''}`}
                  style={{ textAlign: 'left', padding: '7px 11px', display: 'grid', gap: 2 }}
                >
                  <span style={{ fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <span>
                      {r.prepared_by_name || 'Staff'} · {r.report_date}
                      {shiftCode ? ` (${shiftCode})` : ''}
                    </span>
                    {r.is_sample && <SampleBadge expiresAt={r.sample_expires_at} />}
                    {duplicateIds.has(r.id) && <span className="badge badge-sm badge-warn">Duplicate</span>}
                  </span>
                  <span style={{ fontSize: 11, opacity: 0.85 }}>
                    {r.entries.length} row{r.entries.length === 1 ? '' : 's'} · {r.status.toUpperCase()}
                    {headName ? ` → ${headName}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {selectedInboxReport && (
        <>
          {selectedDup && (
            <div className="no-print card card-pad row-wrap" role="alert">
              <span className="u-flex-1-1-130px-min-width-0">
                <strong>Duplicate report.</strong> {selectedDup.twins.length} other report
                {selectedDup.twins.length === 1 ? '' : 's'} exist for the same person, date and shift.{' '}
                {selectedDup.isSuggestedDelete
                  ? 'This is the extra copy: the other one has more progress or more rows.'
                  : 'This looks like the copy to keep; open the other one to delete it.'}
              </span>
              {canDeleteDuplicate && onDeleteDuplicate ? (
                <button
                  type="button"
                  className="btn u-color-var-danger"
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
            <div className="no-print card" style={{ padding: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: 1, minWidth: 220 }}
                placeholder="Head remarks / review note (optional)..."
                value={headRemarksInput}
                onChange={(e) => onChangeHeadRemarks(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || selectedInboxReport.status === 'checked'}
                onClick={() => onReviewReport(selectedInboxReport, 'checked')}
              >
                {selectedInboxReport.status === 'checked' ? '✓ Checked' : 'Check & Approve'}
              </button>
              <button
                type="button"
                className="btn u-color-var-danger"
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
          ) : (
            <div className="no-print card" style={{ padding: '10px 14px', fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
