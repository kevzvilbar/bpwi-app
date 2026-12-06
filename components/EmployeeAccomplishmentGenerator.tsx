'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import {
  ACCOMPLISHMENT_REPORT_COLUMNS,
  DAILY_ACTIVITY_REPORT_COLUMNS,
  buildOwnActivityOrFilter,
  fetchPaviaReadingsForReport,
} from '@/lib/query-columns';
import type { DailyActivityRow } from '@/lib/activity-types';
import {
  buildEmployeeAccomplishmentEntries,
  createBlankAccomplishmentEntry,
  type AccomplishmentEntry,
  type AccomplishmentReportRow,
  type PaviaDailyReadingForReport,
} from '@/lib/accomplishment-form';
import AccomplishmentEntryEditor from '@/components/AccomplishmentEntryEditor';
import AccomplishmentFormSheet from '@/components/AccomplishmentFormSheet';
import { AlertBanner, EmptyState } from '@/components/ui';
import { buildPrintDocumentTitle, printDocument } from '@/lib/print-document';

export interface EmployeeAccomplishmentGeneratorProps {
  orgId: string;
  today: string;
  userName: string;
  userJobTitle: string | null;
  operators: Array<{
    id: string;
    full_name: string;
    position: string | null;
    department_head_id?: string | null;
  }>;
  heads: Array<{
    id: string;
    full_name: string | null;
    role: string;
    job_title: string | null;
  }>;
  areas: Array<{ id: string; code: string; name: string | null }>;
}

/**
 * Allows Department Heads and Admins to pick any active employee and date,
 * generate their BPEMS-F-002 Daily Accomplishment Report from logged Lead & Crew
 * activities (or load their saved report), optionally edit rows/signatories,
 * and print / save PDF cleanly.
 */
export default function EmployeeAccomplishmentGenerator({
  orgId,
  today,
  userName,
  userJobTitle,
  operators,
  heads,
  areas,
}: EmployeeAccomplishmentGeneratorProps) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const areaCodeById = useMemo(() => new Map(areas.map((a) => [a.id, a.code])), [areas]);
  const opById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);
  const headById = useMemo(() => new Map(heads.map((h) => [h.id, h])), [heads]);

  const defaultCheckerTitle = userJobTitle || 'Project Head/Technical Head';

  const [selectedOpId, setSelectedOpId] = useState<string>('');
  const [reportDate, setReportDate] = useState<string>(today);
  const [entries, setEntries] = useState<AccomplishmentEntry[]>([createBlankAccomplishmentEntry(0)]);
  const [liveEntries, setLiveEntries] = useState<AccomplishmentEntry[]>([]);
  const [savedReport, setSavedReport] = useState<AccomplishmentReportRow | null>(null);
  const [sourceMode, setSourceMode] = useState<'activities' | 'saved'>('activities');

  const [preparedName, setPreparedName] = useState<string>('');
  const [preparedTitle, setPreparedTitle] = useState<string>('Project & Maintenance Staff');
  const [checkedByName, setCheckedByName] = useState<string>(userName);
  const [checkedByTitle, setCheckedByTitle] = useState<string>(defaultCheckerTitle);
  const [showEditor, setShowEditor] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string>('');
  const [paviaWarn, setPaviaWarn] = useState<string>('');
  const [infoMsg, setInfoMsg] = useState<string>('');
  const reqSeqRef = useRef<number>(0);

  const applyFromLiveActivities = useCallback(
    (
      opId: string,
      mapped: AccomplishmentEntry[],
      targetDate: string,
    ) => {
      const op = opById.get(opId);
      setSourceMode('activities');
      setPreparedName(op?.full_name ?? '');
      setPreparedTitle(op?.position || 'Project & Maintenance Staff');
      setCheckedByName(userName);
      setCheckedByTitle(defaultCheckerTitle);
      setEntries(mapped.length > 0 ? mapped : [createBlankAccomplishmentEntry(0)]);
      setInfoMsg(
        mapped.length > 0
          ? `Generated ${mapped.length} row${mapped.length === 1 ? '' : 's'} from ${op?.full_name ?? 'employee'}'s logged activities on ${targetDate}.`
          : `No real activities logged for ${op?.full_name ?? 'this employee'} on ${targetDate}. You can add rows manually before printing.`,
      );
    },
    [opById, userName, defaultCheckerTitle],
  );

  const applyFromSavedReport = useCallback(
    (rep: AccomplishmentReportRow, opId: string) => {
      const op = opById.get(opId);
      setSourceMode('saved');
      setEntries(rep.entries.length > 0 ? rep.entries : [createBlankAccomplishmentEntry(0)]);
      setPreparedName(rep.prepared_by_name || op?.full_name || '');
      setPreparedTitle(rep.prepared_by_title || op?.position || 'Project & Maintenance Staff');

      if (rep.status === 'checked') {
        const checkerFallback = rep.checked_by ? headById.get(rep.checked_by) : undefined;
        setCheckedByName(rep.checked_by_name || checkerFallback?.full_name || userName);
        setCheckedByTitle(rep.checked_by_title || checkerFallback?.job_title || defaultCheckerTitle);
      } else {
        setCheckedByName(userName);
        setCheckedByTitle(defaultCheckerTitle);
      }
      setInfoMsg(
        `Loaded saved ${rep.status.toUpperCase()} report for ${op?.full_name ?? 'employee'} (${rep.report_date}).`,
      );
    },
    [opById, headById, userName, defaultCheckerTitle],
  );

  const loadEmployeeReport = useCallback(
    async (opId: string, targetDate: string) => {
      if (!opId || !targetDate) return;
      const reqId = ++reqSeqRef.current;
      setLoading(true);
      setErrMsg('');
      setPaviaWarn('');
      setInfoMsg('');

      try {
        const opFilter = buildOwnActivityOrFilter(null, opId);
        let actQuery = sb
          .from('daily_activities')
          .select(DAILY_ACTIVITY_REPORT_COLUMNS)
          .eq('organization_id', orgId)
          .eq('is_sample', false)
          .eq('activity_date', targetDate)
          .order('started_at', { ascending: true });
        if (opFilter) actQuery = actQuery.or(opFilter);

        const repQuery = sb
          .from('accomplishment_reports')
          .select(ACCOMPLISHMENT_REPORT_COLUMNS)
          .eq('organization_id', orgId)
          .eq('is_sample', false)
          .eq('report_date', targetDate)
          .eq('operator_id', opId)
          .order('updated_at', { ascending: false })
          .limit(1);

        const paviaPromise = fetchPaviaReadingsForReport<PaviaDailyReadingForReport>(sb, {
          orgId,
          readingDate: targetDate,
          operatorId: opId,
          matchBy: 'operator',
        });

        const [actsRes, repsRes, paviaRes] = await Promise.all([actQuery, repQuery, paviaPromise]);
        if (reqSeqRef.current !== reqId) return;

        if (actsRes.error) {
          setErrMsg(actsRes.error.message);
          return;
        }
        if (paviaRes.error) {
          setPaviaWarn(`Pavia Plant readings could not be loaded (${paviaRes.error}). Plant meter rows may be missing from this report.`);
        }

        const actRows = (actsRes.data ?? []) as DailyActivityRow[];
        const mapped = buildEmployeeAccomplishmentEntries(actRows, opId, areaCodeById, paviaRes.data);
        setLiveEntries(mapped);

        const foundSaved =
          !repsRes.error && Array.isArray(repsRes.data) && repsRes.data.length > 0
            ? (repsRes.data[0] as AccomplishmentReportRow)
            : null;
        setSavedReport(foundSaved);

        applyFromLiveActivities(opId, mapped, targetDate);
      } catch (err: unknown) {
        if (reqSeqRef.current !== reqId) return;
        setErrMsg(getErrorMessage(err, 'Failed to load employee activities.'));
      } finally {
        if (reqSeqRef.current === reqId) setLoading(false);
      }
    },
    [sb, orgId, areaCodeById, applyFromLiveActivities],
  );

  useEffect(() => {
    if (!selectedOpId || !reportDate) return;
    void loadEmployeeReport(selectedOpId, reportDate);
  }, [selectedOpId, reportDate, loadEmployeeReport]);

  const updateEntry = (idx: number, patch: Partial<AccomplishmentEntry>) => {
    setEntries((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const selectedOp = selectedOpId ? opById.get(selectedOpId) : undefined;
  const activeSavedSheetMeta = sourceMode === 'saved' && savedReport ? savedReport : null;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {/* Generator Controls */}
      <div className="no-print card mobile-toolbar-compact" style={{ padding: 14, display: 'grid', gap: 12 }}>
        <div className="row-between-wrap" style={{ gap: 10 }}>
          <div>
            <strong style={{ fontSize: 14 }}>Generate Employee BPEMS-F-002 Report</strong>
            <div className="text-secondary-xs">
              Select any employee and date to pull their logged activities (Lead + Co-Operator/Crew), edit if needed, and print.
            </div>
          </div>

          <div className="row-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!selectedOpId || loading}
              onClick={() => void loadEmployeeReport(selectedOpId, reportDate)}
            >
              {loading ? 'Loading…' : 'Reload Logged Activities'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!selectedOpId || loading}
              onClick={() =>
                printDocument({
                  title: buildPrintDocumentTitle([
                    'BPEMS-F-002',
                    preparedName || selectedOp?.full_name || 'Employee',
                    reportDate,
                  ]),
                  preset: 'a4-landscape',
                })
              }
            >
              Print / Save PDF
            </button>
          </div>
        </div>

        <div className="report-meta-grid">
          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Employee *
            <select
              className="input"
              aria-label="Employee"
              value={selectedOpId}
              onChange={(e) => setSelectedOpId(e.target.value)}
            >
              <option value="">— Select Employee —</option>
              {operators.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.full_name}{op.position ? ` · ${op.position}` : ''}
                </option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Report Date
            <input
              type="date"
              className="input"
              aria-label="Employee report date"
              value={reportDate}
              onChange={(e) => e.target.value && setReportDate(e.target.value)}
            />
          </label>

          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Prepared By
            <input
              className="input"
              aria-label="Employee Prepared By"
              value={preparedName}
              disabled={!selectedOpId}
              onChange={(e) => setPreparedName(e.target.value)}
            />
          </label>

          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Designation / Title
            <input
              className="input"
              aria-label="Employee Designation"
              value={preparedTitle}
              disabled={!selectedOpId}
              onChange={(e) => setPreparedTitle(e.target.value)}
            />
          </label>

          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Checked By
            <input
              className="input"
              aria-label="Employee Checked By"
              value={checkedByName}
              disabled={!selectedOpId}
              onChange={(e) => setCheckedByName(e.target.value)}
            />
          </label>

          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Checked By Title
            <input
              className="input"
              aria-label="Employee Checked By Title"
              value={checkedByTitle}
              disabled={!selectedOpId}
              onChange={(e) => setCheckedByTitle(e.target.value)}
            />
          </label>
        </div>

        {errMsg && <AlertBanner tone="danger">{errMsg}</AlertBanner>}
        {paviaWarn && <AlertBanner tone="warn">{paviaWarn}</AlertBanner>}
        {!errMsg && infoMsg && selectedOpId && (
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
            {infoMsg}
          </div>
        )}

        {savedReport && selectedOpId && (
          <AlertBanner tone="info">
            <div className="row-between-wrap" style={{ gap: 8 }}>
              <span>
                <b>{selectedOp?.full_name ?? 'Employee'}</b> already has a saved{' '}
                <b>{savedReport.status.toUpperCase()}</b> report for {reportDate} ({savedReport.entries.length} row
                {savedReport.entries.length === 1 ? '' : 's'}).
              </span>
              <div className="row-wrap" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${sourceMode === 'saved' ? 'btn-primary' : ''}`}
                  onClick={() => applyFromSavedReport(savedReport, selectedOpId)}
                >
                  Load Saved Report
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${sourceMode === 'activities' ? 'btn-primary' : ''}`}
                  onClick={() => applyFromLiveActivities(selectedOpId, liveEntries, reportDate)}
                >
                  Use Logged Activities ({liveEntries.length})
                </button>
              </div>
            </div>
          </AlertBanner>
        )}

        {selectedOpId && (
          <>
            <div className="row-between-wrap" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowEditor((v) => !v)}
              >
                {showEditor ? 'Hide Row Editor' : `Edit Rows (${entries.length})`}
              </button>
              <button
                type="button"
                className="btn btn-add btn-sm"
                onClick={() => setEntries((prev) => [...prev, createBlankAccomplishmentEntry(prev.length)])}
              >
                + Add Row
              </button>
            </div>

            {showEditor && (
              <AccomplishmentEntryEditor
                entries={entries}
                isLocked={false}
                onUpdate={updateEntry}
                onRemove={(idx) => setEntries((prev) => prev.filter((_, i) => i !== idx))}
              />
            )}
          </>
        )}
      </div>

      {!selectedOpId ? (
        <div className="card card-pad">
          <EmptyState
            minHeight={180}
            title="Select an employee to generate their report"
            description="Choose an operator or staff member and date above to build their BPEMS-F-002 Daily Accomplishment Report for printing or PDF export."
          />
        </div>
      ) : (
        <AccomplishmentFormSheet
          reportDate={reportDate}
          entries={entries}
          preparedByName={preparedName}
          preparedByTitle={preparedTitle}
          preparedSignatureUrl={activeSavedSheetMeta?.prepared_signature_data}
          checkedByName={checkedByName || null}
          checkedByTitle={checkedByTitle || null}
          checkedSignatureUrl={
            activeSavedSheetMeta?.status === 'checked' ? activeSavedSheetMeta.checked_signature_data : null
          }
          status={activeSavedSheetMeta?.status ?? 'checked'}
          submittedAt={activeSavedSheetMeta?.submitted_at}
          checkedAt={activeSavedSheetMeta?.checked_at}
          isSample={false}
        />
      )}
    </div>
  );
}
