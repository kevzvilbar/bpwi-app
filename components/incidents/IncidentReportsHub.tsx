'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import {
  INCIDENT_FORM_CODE,
  canFileIncidentReport,
  canViewAllIncidents,
  filterIncidentReports,
  type IncidentHeadOption,
  type IncidentOperatorOption,
  type IncidentReportDraftInput,
  type IncidentReportRow,
  type IncidentScopeTab,
  type IncidentStatusFilter,
} from '@/lib/incident-reports';
import {
  deleteIncidentReport,
  noteIncidentReport,
  removeIncidentPhotos,
  returnIncidentReport,
  saveIncidentReport,
  uploadIncidentPhoto,
} from '@/lib/incident-reports-api';
import { AlertBanner, Badge, Card, ChipButton, EmptyState, PageHeader, SegmentedTabs } from '@/components/ui';
import SignaturePadModal, { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import IncidentReportEditorModal from '@/components/incidents/IncidentReportEditorModal';
import IncidentReportList from '@/components/incidents/IncidentReportList';
import IncidentReportReviewModal from '@/components/incidents/IncidentReportReviewModal';

export interface IncidentReportsHubProps {
  orgId: string;
  userId: string;
  userName: string;
  userRole: string;
  userJobTitle?: string | null;
  operatorId: string | null;
  today: string;
  initialSignatureData: string | null;
  initialReports: IncidentReportRow[];
  operators: IncidentOperatorOption[];
  heads: IncidentHeadOption[];
  sites: string[];
  migrationMissing?: boolean;
  initialError?: string;
}

const STATUS_FILTERS: ReadonlyArray<{ id: IncidentStatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending Note' },
  { id: 'returned', label: 'Returned' },
  { id: 'noted', label: 'Noted' },
  { id: 'draft', label: 'Draft' },
];

export default function IncidentReportsHub({
  orgId,
  userId,
  userName,
  userRole,
  userJobTitle,
  operatorId,
  today,
  initialSignatureData,
  initialReports,
  operators,
  heads,
  sites,
  migrationMissing = false,
  initialError = '',
}: IncidentReportsHubProps) {
  const canViewAll = canViewAllIncidents(userRole);
  const canFile = canFileIncidentReport(userRole);

  const [reports, setReports] = useState<IncidentReportRow[]>(initialReports);
  const [scopeTab, setScopeTab] = useState<IncidentScopeTab>(canViewAll ? 'inbox' : 'mine');
  const [statusFilter, setStatusFilter] = useState<IncidentStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mySignature, setMySignature] = useState<string | null>(initialSignatureData);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<IncidentReportRow | null>(null);
  const [reviewingRow, setReviewingRow] = useState<IncidentReportRow | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'ok' | 'danger' | 'info'; message: string } | null>(
    initialError ? { tone: 'danger', message: initialError } : null,
  );
  const [isMigrationMissing, setIsMigrationMissing] = useState(migrationMissing);

  useEffect(() => {
    setMySignature(initialSignatureData);
  }, [initialSignatureData]);

  useEffect(() => {
    const onSigSync = (e: Event) => {
      setMySignature((e as CustomEvent<string | null>).detail ?? null);
    };
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigSync);
    return () => window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigSync);
  }, []);

  const pendingInboxCount = useMemo(
    () => reports.filter((r) => r.status === 'submitted').length,
    [reports],
  );

  const myReportsCount = useMemo(
    () => reports.filter((r) => r.reported_by === userId).length,
    [reports, userId],
  );

  const filteredReports = useMemo(
    () =>
      filterIncidentReports(reports, {
        scope: canViewAll ? scopeTab : 'mine',
        userId,
        status: statusFilter,
        query: searchQuery,
      }),
    [reports, canViewAll, scopeTab, userId, statusFilter, searchQuery],
  );

  function upsertRow(nextRow: IncidentReportRow) {
    setReports((prev) => {
      const idx = prev.findIndex((r) => r.id === nextRow.id);
      if (idx === -1) return [nextRow, ...prev];
      const copy = [...prev];
      copy[idx] = nextRow;
      return copy;
    });
  }

  function openNewReport() {
    setEditingRow(null);
    setModalError('');
    setEditorOpen(true);
  }

  function openEditReport(row: IncidentReportRow) {
    setReviewingRow(null);
    setEditingRow(row);
    setModalError('');
    setEditorOpen(true);
  }

  function openReviewReport(row: IncidentReportRow) {
    setModalError('');
    setReviewingRow(row);
  }

  async function handleSaveReport(
    draft: IncidentReportDraftInput,
    targetStatus: 'draft' | 'submitted' | 'returned',
  ) {
    setBusy(true);
    setModalError('');
    const res = await saveIncidentReport(supabaseBrowser, {
      id: editingRow?.id ?? null,
      orgId,
      userId,
      operatorId,
      draft,
      status: targetStatus,
    });
    setBusy(false);

    if (res.migrationMissing) {
      setIsMigrationMissing(true);
    }
    if (res.error || !res.data) {
      setModalError(res.error || 'Could not save incident report.');
      return;
    }

    upsertRow(res.data);
    setEditorOpen(false);
    setEditingRow(null);
    setBanner({
      tone: 'ok',
      message:
        targetStatus === 'submitted' && editingRow?.status === 'noted'
          ? 'Incident report updated and sent back to Pending Note for re-noting.'
          : targetStatus === 'submitted'
          ? 'Incident report submitted and stamped with Prepared By sign-off.'
          : 'Incident report draft saved.',
    });
    if (targetStatus === 'submitted') {
      setReviewingRow(res.data);
    }
  }

  async function handleNoteReport(row: IncidentReportRow, notedByName: string) {
    setBusy(true);
    setModalError('');
    const res = await noteIncidentReport(supabaseBrowser, { id: row.id, notedByName });
    setBusy(false);

    if (res.error || !res.data) {
      setModalError(res.error || 'Could not note incident report.');
      return;
    }
    upsertRow(res.data);
    setReviewingRow(res.data);
    setBanner({
      tone: 'ok',
      message: `Incident report noted by ${res.data.noted_by_name || notedByName}. Ready to print or save as PDF.`,
    });
  }

  async function handleReturnReport(row: IncidentReportRow, returnNote: string) {
    setBusy(true);
    setModalError('');
    const res = await returnIncidentReport(supabaseBrowser, { id: row.id, returnNote });
    setBusy(false);

    if (res.error || !res.data) {
      setModalError(res.error || 'Could not return incident report.');
      return;
    }
    upsertRow(res.data);
    setReviewingRow(res.data);
    setBanner({
      tone: 'info',
      message:
        row.status === 'noted'
          ? 'Incident report flagged and sent back to its creator for revision.'
          : 'Incident report returned to reporter for revision.',
    });
  }

  async function handleDeleteReport(row: IncidentReportRow) {
    setBusy(true);
    setModalError('');
    const res = await deleteIncidentReport(supabaseBrowser, {
      id: row.id,
      photoStoragePaths: row.photo_storage_paths,
    });
    setBusy(false);

    if (res.error) {
      setModalError(res.error);
      return;
    }
    setReports((prev) => prev.filter((r) => r.id !== row.id));
    setReviewingRow(null);
    setBanner({ tone: 'info', message: 'Incident report deleted.' });
  }

  return (
    <>
      <div className={`inc-shell${reviewingRow ? ' no-print' : ''}`}>
        <PageHeader
          title="Incident Reports"
          subtitle={`${INCIDENT_FORM_CODE} · File operational or safety incident reports, track supervisor noting, and print official HR forms.`}
          badges={
            canViewAll && pendingInboxCount > 0 ? (
              <Badge tone="info">{pendingInboxCount} pending note</Badge>
            ) : undefined
          }
          actions={
            canFile ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={isMigrationMissing}
                onClick={openNewReport}
              >
                + New Incident Report
              </button>
            ) : undefined
          }
        />

        {isMigrationMissing && (
          <AlertBanner tone="warn">
            <strong>Database migration required:</strong> Apply migration <strong>076_incident_reports.sql</strong> in Supabase to enable Incident Reports (BPHRD-F-0043).
          </AlertBanner>
        )}

        {banner && (
          <AlertBanner
            tone={banner.tone}
            onDismiss={() => setBanner(null)}
          >
            {banner.message}
          </AlertBanner>
        )}

        <Card className="inc-controls-card">
          {canViewAll && (
            <SegmentedTabs
              ariaLabel="Incident report scope"
              value={scopeTab}
              onChange={setScopeTab}
              items={[
                {
                  id: 'inbox',
                  label: pendingInboxCount > 0 ? `Review Inbox (${pendingInboxCount})` : 'Review Inbox',
                },
                {
                  id: 'mine',
                  label: `My Reports (${myReportsCount})`,
                },
              ]}
            />
          )}

          <div className="inc-filter-row">
            <div className="inc-status-chips" role="group" aria-label="Filter by status">
              {STATUS_FILTERS.map((f) => (
                <ChipButton
                  key={f.id}
                  active={statusFilter === f.id}
                  onClick={() => setStatusFilter(f.id)}
                >
                  {f.label}
                </ChipButton>
              ))}
            </div>

            <div className="inc-search-wrap">
              <input
                type="search"
                className="input"
                aria-label="Search incident reports"
                placeholder="Search employee, site, location, details…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </Card>

        {filteredReports.length === 0 ? (
          <Card>
            <EmptyState
              title={
                reports.length === 0
                  ? 'No incident reports filed yet'
                  : 'No incident reports match these filters'
              }
              description={
                reports.length === 0
                  ? canFile
                    ? 'File an official BPHRD-F-0043 Incident Report whenever an operational, equipment, or safety event occurs.'
                    : 'Incident reports filed in your organization will appear here.'
                  : 'Try clearing the search box or switching status filters.'
              }
              action={
                reports.length === 0 && canFile && !isMigrationMissing ? (
                  <button type="button" className="btn btn-primary" onClick={openNewReport}>
                    + New Incident Report
                  </button>
                ) : reports.length > 0 ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setStatusFilter('all');
                      setSearchQuery('');
                    }}
                  >
                    Clear Filters
                  </button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <IncidentReportList
            reports={filteredReports}
            userId={userId}
            userRole={userRole}
            canViewAll={canViewAll}
            onOpenReview={openReviewReport}
            onOpenEdit={openEditReport}
          />
        )}
      </div>

      <IncidentReportEditorModal
        open={editorOpen}
        editingRow={editingRow}
        today={today}
        userName={userName}
        userJobTitle={userJobTitle}
        operatorId={operatorId}
        mySignature={mySignature}
        operators={operators}
        heads={heads}
        sites={sites}
        busy={busy}
        error={modalError}
        onClose={() => {
          setEditorOpen(false);
          setEditingRow(null);
          setModalError('');
        }}
        onOpenSignature={() => setSignatureModalOpen(true)}
        onUploadPhoto={(file) => uploadIncidentPhoto(supabaseBrowser, orgId, file)}
        onCleanupPhotos={(paths) => removeIncidentPhotos(supabaseBrowser, paths)}
        onSave={handleSaveReport}
      />

      <IncidentReportReviewModal
        report={reviewingRow}
        userId={userId}
        userRole={userRole}
        userName={userName}
        mySignature={mySignature}
        busy={busy}
        error={modalError}
        onClose={() => {
          setReviewingRow(null);
          setModalError('');
        }}
        onEdit={openEditReport}
        onDelete={handleDeleteReport}
        onNote={handleNoteReport}
        onReturn={handleReturnReport}
        onOpenSignature={() => setSignatureModalOpen(true)}
      />

      <SignaturePadModal
        open={signatureModalOpen}
        initialSignature={mySignature}
        saveToProfile
        title="My Digital Signature"
        subtitle="Saved privately and stamped automatically on Incident Reports (BPHRD-F-0043) when submitting or noting."
        onClose={() => setSignatureModalOpen(false)}
        onSaved={(nextSig) => setMySignature(nextSig)}
      />
    </>
  );
}
