'use client';

import { useState } from 'react';
import EmployeeAccomplishmentGenerator from '@/components/EmployeeAccomplishmentGenerator';
import AccomplishmentInboxPanel from '@/components/reports/AccomplishmentInboxPanel';
import MeterReadingsReport from './reports/MeterReadingsReport';
import AreaReportModal from '@/components/reports/AreaReportModal';
import BulkAccomplishmentPrintModal from '@/components/reports/BulkAccomplishmentPrintModal';
import MyShiftReportPanel from '@/components/reports/MyShiftReportPanel';
import {
  emptyEntry,
  type AccomplishmentReportsProps,
  type HeadOption,
  type OperatorOption,
  type ShiftOption,
} from '@/components/reports/accomplishment-types';
import { useAccomplishmentReports } from '@/components/reports/useAccomplishmentReports';
import { useDeleteDuplicateReport } from '@/components/reports/useDeleteDuplicateReport';
import { useBulkDeleteDuplicates } from '@/components/reports/useBulkDeleteDuplicates';
import SignaturePadModal from '@/components/SignaturePadModal';
import { AlertBanner, SegmentedTabs } from '@/components/ui';
import { buildPrintDocumentTitle, printDocument } from '@/lib/print-document';

export type { HeadOption, OperatorOption, ShiftOption };

export default function AccomplishmentReports(p: AccomplishmentReportsProps) {
  const s = useAccomplishmentReports(p);
  const deleteDuplicate = useDeleteDuplicateReport({
    sb: s.sb, reports: s.reports, setReports: s.setReports, setMsg: s.setMsg, onDeleted: s.setSelectedInboxId,
  });
  const deleteDuplicates = useBulkDeleteDuplicates({ sb: s.sb, setReports: s.setReports, setMsg: s.setMsg });
  const [meterOpen,setMeterOpen]=useState(false);
  const [areaReportOpen, setAreaReportOpen] = useState(false);
  const canGenerateAreaReport = p.userRole === 'admin' || p.userRole === 'manager';

  return (
    <div className="card-pad w-full" style={{ maxWidth: 1360, margin: '0 auto', display: 'grid', gap: 12 }}>
      {/* Top Toolbar */}
      <div className="no-print card mobile-toolbar-compact" style={{ padding: '10px 14px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="u-6b4bbac">
          <h1 className="page-title u-font-size-15px">Daily Accomplishment Reports</h1>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            BPEMS-F-002 · End-of-Shift Technical &amp; Project Report
          </span>
        </div>

        {p.canVerify && (s.canSubmitReport || s.canReviewRole) && (
          <SegmentedTabs
            ariaLabel="Accomplishment report view"
            size="sm"
            className="mobile-full-tabs"
            value={s.tab}
            onChange={s.handleTabChange}
            items={[
              { id: 'inbox', label: `Head Inbox${s.pendingCount > 0 ? ` (${s.pendingCount})` : ''}` },
              ...(s.canReviewRole ? [{ id: 'generate' as const, label: 'Generate Employee Report' }] : []),
              ...(s.canSubmitReport
                ? [{ id: 'my' as const, label: s.sampleOnlyReport ? 'My Sample Report' : 'My Shift Report' }]
                : []),
            ]}
          />
        )}

        <div className="mobile-action-grid u-margin-left-auto">
          {canGenerateAreaReport && <button type="button" className="btn" onClick={()=>setMeterOpen(true)}>Meter Readings</button>}
          {canGenerateAreaReport && meterOpen && <MeterReadingsReport today={p.today} onClose={()=>setMeterOpen(false)}/>}
          {canGenerateAreaReport && (
            <button
              type="button"
              className="btn"
              onClick={() => setAreaReportOpen(true)}
            >
              Area Report (PDF)
            </button>
          )}
          {p.canVerify && (
            <a
              href="/api/reports/leave-export"
              className="btn"
              style={{ fontSize: 12, textDecoration: 'none' }}
              title="Download annual Leave & Holiday Worked CSV"
            >
              Leave/Holiday Export
            </a>
          )}
          {s.tab !== 'generate' && (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => s.setBulkPrintOpen(true)}
              >
                Bulk Print Checked
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  printDocument({
                    title: buildPrintDocumentTitle([
                      'BPEMS-F-002',
                      s.tab === 'inbox' && s.selectedInboxReport
                        ? s.selectedInboxReport.prepared_by_name
                        : s.preparedName || p.userName,
                      s.tab === 'inbox' && s.selectedInboxReport
                        ? s.selectedInboxReport.report_date
                        : s.reportDate,
                    ]),
                    preset: 'a4-landscape',
                  })
                }
              >
                Print / Save PDF
              </button>
            </>
          )}
        </div>
      </div>

      {p.migrationMissing && (
        <AlertBanner className="no-print" tone="warn">
          Database migration <code>014_accomplishment_reports.sql</code> has not been applied yet. You can preview and print forms, and once you run migration <code>014</code> in Supabase SQL Editor, saving and sending to heads will be live.
        </AlertBanner>
      )}

      {s.msg && (
        <AlertBanner className="no-print" tone={s.msg.kind === 'err' ? 'danger' : 'ok'}>
          {s.msg.text}
        </AlertBanner>
      )}

      {/* HEAD INBOX TAB */}
      {s.tab === 'inbox' && p.canVerify && (
        <AccomplishmentInboxPanel
          inboxScope={s.inboxScope}
          onChangeScope={s.setInboxScope}
          inboxFilter={s.inboxFilter}
          onChangeFilter={s.setInboxFilter}
          pendingCount={s.pendingCount}
          inboxReports={s.inboxReports}
          selectedInboxReport={s.selectedInboxReport}
          headById={s.headById}
          shiftsById={s.shiftsById}
          headRemarksInput={s.headRemarksInput}
          onChangeHeadRemarks={s.setHeadRemarksInput}
          canReviewRole={s.canReviewRole}
          canSubmitReport={s.canSubmitReport}
          hasProfileSignature={Boolean(s.profileSig)}
          onManageSignature={() => s.setSigModalMode('profile')}
          busy={s.busy}
          onSelectReport={(r) => {
            s.setSelectedInboxId(r.id);
            s.setHeadRemarksInput(r.head_remarks ?? '');
          }}
          onReviewReport={(r, decision) => void s.reviewReport(r, decision)}
          approveBlockReason={s.selectedInboxReport?.is_sample ? null : s.inboxLogs.approveBlockReason}
          onSwitchTab={s.setTab}
          onOpenBulkPrint={() => s.setBulkPrintOpen(true)}
          allReports={s.reports}
          canDeleteDuplicate={p.userRole === 'admin'}
          onDeleteDuplicate={(r) => void deleteDuplicate(r)}
          onDeleteDuplicates={(rows) => void deleteDuplicates(rows)}
        />
      )}

      {/* GENERATE EMPLOYEE REPORT TAB (Admin & Department Head) */}
      {s.tab === 'generate' && s.canReviewRole && (
        <EmployeeAccomplishmentGenerator
          orgId={p.orgId}
          today={p.today}
          userName={p.userName}
          userJobTitle={p.userJobTitle}
          operators={p.operators}
          heads={p.heads}
          shifts={p.shifts}
          areas={p.areas}
        />
      )}

      {/* MY SHIFT REPORT TAB */}
      {s.tab === 'my' && s.canSubmitReport && (
        <MyShiftReportPanel
          today={p.today}
          reportDate={s.reportDate}
          shiftTypeId={s.shiftTypeId}
          activeShift={s.activeShift}
          activeWindow={s.activeWindow}
          autoShiftHint={s.autoShiftHint}
          shifts={p.shifts}
          heads={p.heads}
          headById={s.headById}
          assignedHeadId={s.assignedHeadId}
          preparedName={s.preparedName}
          preparedTitle={s.preparedTitle}
          preparedSig={s.preparedSig}
          entries={s.entries}
          editingId={s.editingId}
          activeReportForMy={s.activeReportForMy}
          isLocked={s.isLocked}
          busy={s.busy}
          showPreview={s.showPreview}
          sampleOnlyReport={s.sampleOnlyReport}
          canLogSample={p.canLogSample}
          isSample={s.isSample}
          onChangeDate={(next) => void s.loadReportContextIntoEditor(next)}
          onChangeShift={(nextShiftId) => void s.handleShiftChange(nextShiftId)}
          onChangeAssignedHead={s.setAssignedHeadId}
          onChangePreparedName={s.setPreparedName}
          onChangePreparedTitle={s.setPreparedTitle}
          onOpenSignatureModal={() => s.setSigModalMode('prepared')}
          onClearPreparedSig={() => s.setPreparedSig(null)}
          onToggleSample={s.toggleSample}
          onPullActivities={() => void s.pullActivitiesForDate()}
          onAddEntry={() => s.setEntries((prev) => [...prev, emptyEntry(prev.length)])}
          onUpdateEntry={s.updateEntry}
          onRemoveEntry={(idx) => s.setEntries((prev) => prev.filter((_, i) => i !== idx))}
          onTogglePreview={() => s.setShowPreview((v) => !v)}
          onSaveReport={(status) => void s.saveReport(status)}
          logStates={s.editorLogs.states}
          sendBlockReason={s.isSample ? null : s.editorLogs.sendBlockReason}
        />
      )}

      {s.bulkPrintOpen && (
        <BulkAccomplishmentPrintModal
          open={s.bulkPrintOpen}
          onClose={() => s.setBulkPrintOpen(false)}
          orgId={p.orgId}
          userId={p.userId}
          today={p.today}
          canVerify={p.canVerify}
          initialScope={s.inboxScope}
          operators={p.operators}
          headById={s.headById}
          shiftsById={s.shiftsById}
        />
      )}

      {canGenerateAreaReport && areaReportOpen && (
        <AreaReportModal
          open={areaReportOpen}
          onClose={() => setAreaReportOpen(false)}
          orgId={p.orgId}
          orgName={p.orgName ?? 'BP Waterworks, Inc.'}
          userName={p.userName}
          today={p.today}
        />
      )}

      <SignaturePadModal
        open={s.sigModalMode !== null}
        initialSignature={s.sigModalMode === 'prepared' ? (s.preparedSig ?? s.profileSig) : s.profileSig}
        title="My Digital Signature"
        subtitle="Saved to your private profile and stamped server-side when you submit or verify."
        saveToProfile
        allowSaveToProfileToggle={false}
        onClose={() => s.setSigModalMode(null)}
        onSaved={(nextSig) => {
          s.setProfileSig(nextSig);
          s.setPreparedSig(nextSig);
        }}
      />
    </div>
  );
}
