'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { ACCOMPLISHMENT_REPORT_COLUMNS, ACCOMPLISHMENT_REPORT_COLUMNS_058 } from '@/lib/query-columns';
import { isMissingSignatureSchemaError } from '@/lib/signature-utils';
import { getErrorMessage } from '@/lib/error-utils';
import { formatShortDayDate } from '@/lib/date';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import type { ShiftTypeWindowInput } from '@/lib/accomplishment-shift-window';
import {
  buildBulkAccomplishmentFilename,
  getBulkPrintPresetRange,
  sortCheckedAccomplishmentReports,
  type BulkPrintPreset,
  type BulkPrintSort,
} from '@/lib/accomplishment-bulk-print';
import AccomplishmentFormSheet from '@/components/AccomplishmentFormSheet';
import PrintableDocumentShell from '@/components/PrintableDocumentShell';
import { AlertBanner, Badge, EmptyState, SegmentedTabs } from '@/components/ui';

export interface BulkPrintHeadLookup {
  full_name: string | null;
  job_title: string | null;
}

export interface BulkPrintOperatorOption {
  id: string;
  full_name: string;
  position: string | null;
}

export interface BulkAccomplishmentPrintModalProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  userId: string;
  today: string;
  canVerify: boolean;
  initialScope: 'mine' | 'org';
  operators: BulkPrintOperatorOption[];
  headById: Map<string, BulkPrintHeadLookup>;
  shiftsById?: Map<string, ShiftTypeWindowInput>;
}

const PRESET_OPTIONS: Array<{ id: BulkPrintPreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'first_half', label: '1st–15th' },
  { id: 'second_half', label: '16th–End' },
  { id: 'full_month', label: 'Full Month' },
];

/**
 * Multi-report preview & print/PDF modal for verified (`status = 'checked'`)
 * BPEMS-F-002 Daily Accomplishment Reports, placing one form per landscape page.
 */
export default function BulkAccomplishmentPrintModal({
  open,
  onClose,
  orgId,
  userId,
  today,
  canVerify,
  initialScope,
  operators,
  headById,
  shiftsById,
}: BulkAccomplishmentPrintModalProps) {
  const sb = useMemo(() => supabaseBrowser(), []);

  const [fromDate, setFromDate] = useState<string>(() => getBulkPrintPresetRange(today, 'full_month').from);
  const [toDate, setToDate] = useState<string>(() => today);
  const [scope, setScope] = useState<'mine' | 'org'>(initialScope);
  const [employeeOpId, setEmployeeOpId] = useState<string>('');
  const [sortBy, setSortBy] = useState<BulkPrintSort>('date_asc');

  const [fetchedReports, setFetchedReports] = useState<AccomplishmentReportRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [hitLimit, setHitLimit] = useState<boolean>(false);
  const reqSeqRef = useRef<number>(0);

  const rangeFrom = fromDate <= toDate ? fromDate : toDate;
  const rangeTo = fromDate <= toDate ? toDate : fromDate;

  useEffect(() => {
    if (!open) return;
    const reqId = ++reqSeqRef.current;
    let cancelled = false;

    async function loadCheckedReports() {
      setLoading(true);
      setError('');
      setHitLimit(false);
      try {
        const buildQuery = (cols: string) => {
          let q = sb
            .from('accomplishment_reports')
            .select(cols)
            .eq('organization_id', orgId)
            .eq('status', 'checked')
            .eq('is_sample', false)
            .gte('report_date', rangeFrom)
            .lte('report_date', rangeTo)
            .order('report_date', { ascending: true })
            .order('prepared_by_name', { ascending: true })
            .limit(200);

          if (!canVerify) {
            q = q.eq('submitted_by', userId);
          } else {
            if (scope === 'mine') {
              q = q.eq('assigned_head_id', userId);
            }
            if (employeeOpId) {
              q = q.eq('operator_id', employeeOpId);
            }
          }
          return q;
        };

        let { data, error: fetchErr } = await buildQuery(ACCOMPLISHMENT_REPORT_COLUMNS_058);
        if (fetchErr && isMissingSignatureSchemaError(fetchErr)) {
          const fb = await buildQuery(ACCOMPLISHMENT_REPORT_COLUMNS);
          data = fb.data;
          fetchErr = fb.error;
        }
        if (cancelled || reqId !== reqSeqRef.current) return;

        if (fetchErr) {
          setError(fetchErr.message);
          setFetchedReports([]);
          setSelectedIds(new Set());
          return;
        }

        const rows = (data ?? []) as unknown as AccomplishmentReportRow[];
        setHitLimit(rows.length >= 200);
        setFetchedReports(rows);
        const checkedOnly = rows.filter((r) => r.status === 'checked' && !r.is_sample);
        setSelectedIds(new Set(checkedOnly.map((r) => r.id)));
      } catch (err: unknown) {
        if (cancelled || reqId !== reqSeqRef.current) return;
        setError(getErrorMessage(err, 'Failed to load checked accomplishment reports'));
        setFetchedReports([]);
        setSelectedIds(new Set());
      } finally {
        if (!cancelled && reqId === reqSeqRef.current) {
          setLoading(false);
        }
      }
    }

    void loadCheckedReports();
    return () => {
      cancelled = true;
    };
  }, [open, sb, orgId, userId, canVerify, scope, employeeOpId, rangeFrom, rangeTo]);

  const sortedReports = useMemo(
    () => sortCheckedAccomplishmentReports(fetchedReports, sortBy),
    [fetchedReports, sortBy],
  );

  const selectedReports = useMemo(
    () => sortedReports.filter((r) => selectedIds.has(r.id)),
    [sortedReports, selectedIds],
  );

  const selectedOpName = useMemo(() => {
    if (canVerify && employeeOpId) {
      return operators.find((o) => o.id === employeeOpId)?.full_name ?? null;
    }
    if (!canVerify && selectedReports.length > 0) {
      return selectedReports[0].prepared_by_name || null;
    }
    return null;
  }, [canVerify, employeeOpId, operators, selectedReports]);

  const documentTitle = useMemo(
    () =>
      buildBulkAccomplishmentFilename({
        fromDate: rangeFrom,
        toDate: rangeTo,
        count: selectedReports.length,
        employeeName: selectedOpName,
      }),
    [rangeFrom, rangeTo, selectedReports.length, selectedOpName],
  );

  function applyPreset(preset: BulkPrintPreset) {
    const next = getBulkPrintPresetRange(today, preset);
    setFromDate(next.from);
    setToDate(next.to);
  }

  function toggleReport(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setSelectedIds(new Set(sortedReports.map((r) => r.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  if (!open) return null;

  return (
    <PrintableDocumentShell
      ariaLabel="Bulk Print Checked Accomplishment Reports"
      previewTitle="Bulk Print Checked Reports (BPEMS-F-002)"
      documentTitle={documentTitle}
      pagePreset="a4-landscape"
      maxWidth={1120}
      printLabel={`Print / Save PDF (${selectedReports.length})`}
      printDisabled={loading || selectedReports.length === 0}
      headerExtra={
        <Badge tone={selectedReports.length > 0 ? 'ok' : 'neutral'} size="sm">
          {selectedReports.length} selected
        </Badge>
      }
      scrollHint="Swipe sideways to inspect the full BPEMS-F-002 landscape sheets. Print / Save PDF puts one report per page."
      onClose={onClose}
    >
      {/* Controls & Checklist (hidden in print) */}
      <div className="no-print stack-sm" style={{ marginBottom: 16 }}>
        <div
          className="card card-pad-sm stack-sm"
          style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)' }}
        >
          <div className="row-between-wrap">
            <div className="row-wrap" role="group" aria-label="Quick date range presets">
              {PRESET_OPTIONS.map((preset) => {
                const pr = getBulkPrintPresetRange(today, preset.id);
                const active = rangeFrom === pr.from && rangeTo === pr.to;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`btn btn-xs${active ? ' btn-primary' : ''}`}
                    onClick={() => applyPreset(preset.id)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {canVerify && (
              <SegmentedTabs
                ariaLabel="Bulk print report scope"
                size="sm"
                value={scope}
                onChange={setScope}
                items={[
                  { id: 'mine', label: 'Assigned to Me' },
                  { id: 'org', label: 'All Org' },
                ]}
              />
            )}
          </div>

          <div className="form-grid-sm">
            <label className="field-label" style={{ fontSize: 12 }}>
              From
              <input
                type="date"
                className="input"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!next) return;
                  setFromDate(next);
                  if (next > toDate) setToDate(next);
                }}
              />
            </label>

            <label className="field-label" style={{ fontSize: 12 }}>
              To
              <input
                type="date"
                className="input"
                aria-label="To date"
                value={toDate}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!next) return;
                  setToDate(next);
                  if (next < fromDate) setFromDate(next);
                }}
              />
            </label>

            {canVerify && (
              <label className="field-label" style={{ fontSize: 12 }}>
                Employee
                <select
                  className="input"
                  aria-label="Filter by employee"
                  value={employeeOpId}
                  onChange={(e) => setEmployeeOpId(e.target.value)}
                >
                  <option value="">All Employees</option>
                  {operators.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.full_name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="field-label" style={{ fontSize: 12 }}>
              Order
              <select
                className="input"
                aria-label="Sort checked reports"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as BulkPrintSort)}
              >
                <option value="date_asc">By Date (Oldest First)</option>
                <option value="employee_asc">By Employee Name (A–Z)</option>
              </select>
            </label>
          </div>

          {error && <AlertBanner tone="danger">{error}</AlertBanner>}

          {hitLimit && (
            <AlertBanner tone="warn">
              Showing the first 200 checked reports in this date range. Narrow your From/To dates if printing larger periods.
            </AlertBanner>
          )}

          <div className="row-between-wrap" style={{ paddingTop: 2 }}>
            <div className="row-xs">
              <button
                type="button"
                className="btn btn-xs"
                onClick={selectAll}
                disabled={loading || sortedReports.length === 0 || selectedReports.length === sortedReports.length}
              >
                Select All
              </button>
              <button
                type="button"
                className="btn btn-xs"
                onClick={clearSelection}
                disabled={loading || selectedReports.length === 0}
              >
                Clear
              </button>
              <span className="text-secondary-xs tabular-nums" style={{ marginLeft: 4 }}>
                {selectedReports.length} of {sortedReports.length} checked report{sortedReports.length === 1 ? '' : 's'} selected
              </span>
            </div>
            <span className="text-muted-xs">
              Only checked/verified non-sample BPEMS-F-002 reports are listed. Each selected form prints on its own landscape page.
            </span>
          </div>

          {!loading && sortedReports.length > 0 && (
            <div
              role="group"
              aria-label="Checked accomplishment reports"
              style={{
                maxHeight: 170,
                overflowY: 'auto',
                display: 'grid',
                gap: 4,
                padding: 6,
                borderRadius: 8,
                border: '1px solid var(--border-light)',
                background: 'var(--surface)',
              }}
            >
              {sortedReports.map((r) => {
                const checkerName =
                  r.checked_by_name || (r.checked_by ? headById.get(r.checked_by)?.full_name : null) || 'Head';
                const shiftCode = r.shift_type_id ? shiftsById?.get(r.shift_type_id)?.code : null;
                const checked = selectedIds.has(r.id);
                return (
                  <label
                    key={r.id}
                    className="row-between-wrap"
                    style={{
                      padding: '5px 8px',
                      borderRadius: 6,
                      background: checked ? 'var(--surface-muted)' : 'transparent',
                      cursor: 'pointer',
                      fontSize: 12.5,
                    }}
                  >
                    <span className="row-sm" style={{ minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleReport(r.id)}
                      />
                      <span className="font-bold">{r.prepared_by_name || 'Staff'}</span>
                      <span className="text-secondary-xs tabular-nums">
                        {formatShortDayDate(r.report_date)}
                        {shiftCode ? ` · ${shiftCode}` : ''}
                      </span>
                    </span>
                    <span className="text-secondary-xs tabular-nums">
                      {r.entries.length} row{r.entries.length === 1 ? '' : 's'} · Checked by {checkerName}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Printable Preview Stack */}
      {loading ? (
        <div className="empty-state" style={{ minHeight: 160 }}>
          <span>Loading checked accomplishment reports…</span>
        </div>
      ) : sortedReports.length === 0 ? (
        <EmptyState
          minHeight={160}
          title="No checked accomplishment reports found"
          description="Try widening the From/To date range, switching Scope to All Org, or approving pending reports first."
        />
      ) : selectedReports.length === 0 ? (
        <EmptyState
          minHeight={140}
          title="No reports selected for printing"
          description="Use Select All or check one or more reports above to preview and print them."
          action={
            <button type="button" className="btn btn-primary btn-sm" onClick={selectAll}>
              Select All ({sortedReports.length})
            </button>
          }
        />
      ) : (
        <div className="bpems-bulk-pages">
          {selectedReports.map((r, idx) => (
            <div key={r.id} className="bpems-bulk-page">
              <div
                className="no-print row-between text-secondary-xs"
                style={{ marginBottom: 6, padding: '0 2px' }}
              >
                <span className="font-bold">
                  Report {idx + 1} of {selectedReports.length} · {r.prepared_by_name || 'Staff'}
                </span>
                <span className="tabular-nums">{formatShortDayDate(r.report_date)}</span>
              </div>
              <AccomplishmentFormSheet
                hideScrollHint
                reportDate={r.report_date}
                shift={r.shift_type_id ? shiftsById?.get(r.shift_type_id) ?? null : null}
                entries={r.entries}
                preparedByName={r.prepared_by_name}
                preparedByTitle={r.prepared_by_title}
                preparedSignatureUrl={r.prepared_signature_data}
                checkedByName={
                  r.checked_by_name ||
                  (r.checked_by ? headById.get(r.checked_by)?.full_name : null)
                }
                checkedByTitle={
                  r.checked_by_title ||
                  (r.checked_by ? headById.get(r.checked_by)?.job_title : null)
                }
                checkedSignatureUrl={r.checked_signature_data}
                status={r.status}
                submittedAt={r.submitted_at}
                checkedAt={r.checked_at}
                isSample={Boolean(r.is_sample)}
              />
            </div>
          ))}
        </div>
      )}
    </PrintableDocumentShell>
  );
}
