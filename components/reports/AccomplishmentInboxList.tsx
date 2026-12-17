'use client';

import { useMemo, useState } from 'react';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';
import type { ShiftTypeWindowInput } from '@/lib/accomplishment-shift-window';
import { duplicateInfo, duplicateReportIds } from '@/lib/accomplishment-duplicate-detect';
import { SampleBadge } from '@/components/SampleBadge';
import type { InboxHeadLookup } from './AccomplishmentInboxPanel';

interface Props {
  reports: AccomplishmentReportRow[];
  /** Every non-draft report in scope, so a twin hidden by the status filter still counts as a duplicate. */
  allReports: AccomplishmentReportRow[];
  selectedId: string | null;
  headById: Map<string, InboxHeadLookup>;
  shiftsById?: Map<string, ShiftTypeWindowInput>;
  canDelete: boolean;
  onSelect: (r: AccomplishmentReportRow) => void;
  onDeleteDuplicate: (report: AccomplishmentReportRow) => void;
  onDeleteDuplicates: (reports: AccomplishmentReportRow[]) => void;
}

export function formatReportDay(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** Date-grouped card grid of submitted reports with status, shift and duplicate markers. */
export default function AccomplishmentInboxList({
  reports, allReports, selectedId, headById, shiftsById, canDelete, onSelect, onDeleteDuplicate, onDeleteDuplicates,
}: Props) {
  const [query, setQuery] = useState('');
  const [dupOnly, setDupOnly] = useState(false);
  const dupIds = useMemo(() => duplicateReportIds(allReports), [allReports]);
  // Extra copies an admin can clear in one step (drafts are not shown in the inbox, so they are left alone).
  const removable = useMemo(
    () => allReports.filter((r) => r.status !== 'draft' && dupIds.has(r.id) && duplicateInfo(r, allReports)?.isSuggestedDelete),
    [allReports, dupIds],
  );
  const shiftCode = (r: AccomplishmentReportRow) => (r.shift_type_id ? shiftsById?.get(r.shift_type_id)?.code ?? null : null);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = reports
      .filter((r) => (!q || (r.prepared_by_name || '').toLowerCase().includes(q)) && (!dupOnly || dupIds.has(r.id)))
      .sort(
        (a, b) =>
          b.report_date.localeCompare(a.report_date) ||
          (shiftCode(a) ?? '~').localeCompare(shiftCode(b) ?? '~') ||
          (a.prepared_by_name || '').localeCompare(b.prepared_by_name || ''),
      );
    const byDate = new Map<string, AccomplishmentReportRow[]>();
    for (const r of visible) byDate.set(r.report_date, [...(byDate.get(r.report_date) ?? []), r]);
    return Array.from(byDate.entries());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reports, query, dupOnly, dupIds, shiftsById]);

  return (
    <div className="acc-inbox">
      <div className="acc-inbox-tools no-print">
        <input
          className="input acc-inbox-search"
          type="search"
          placeholder="Search employee…"
          aria-label="Search reports by employee name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {dupIds.size > 0 && (
          <button type="button" className={`btn btn-sm${dupOnly ? ' btn-primary' : ''}`} aria-pressed={dupOnly} onClick={() => setDupOnly((v) => !v)}>
            Duplicates ({dupIds.size})
          </button>
        )}
        {canDelete && removable.length > 0 && (
          <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => onDeleteDuplicates(removable)}>
            Remove {removable.length} duplicate{removable.length === 1 ? '' : 's'}
          </button>
        )}
        <span className="acc-inbox-legend" aria-hidden="true">
          <i className="acc-dot is-submitted" />Pending <i className="acc-dot is-checked" />Checked <i className="acc-dot is-returned" />Returned
        </span>
      </div>

      {dupIds.size > 0 && (
        <p className="acc-dup-banner no-print" role="status">
          {dupIds.size} reports share the same employee, date and shift. In each set, "Keep" marksldquo;Keep"Keep" marksrdquo; marks the most complete report (checked first, then most rows).
          {canDelete ? ' Use the Duplicates filter to review them, or clear the extras in one step.' : ' Admins can clear the extras.'}
        </p>
      )}

      {groups.length === 0 && <p className="acc-inbox-none">No reports match this search.</p>}

      {groups.map(([date, rows]) => (
        <section key={date} className="acc-day" aria-label={formatReportDay(date)}>
          <h3 className="acc-day-head">
            <span>{formatReportDay(date)}</span>
            <span className="acc-day-count">{rows.length} report{rows.length === 1 ? '' : 's'}</span>
          </h3>
          <div className="acc-grid">
            {rows.map((r) => {
              const dup = dupIds.has(r.id) ? duplicateInfo(r, allReports) : null;
              const code = shiftCode(r);
              const headName = r.assigned_head_id ? headById.get(r.assigned_head_id)?.full_name : null;
              const selected = selectedId === r.id;
              return (
                <div key={r.id} className={`acc-card is-${r.status}${selected ? ' is-selected' : ''}${dup?.isSuggestedDelete ? ' is-dup' : ''}`}>
                  <button type="button" className="acc-card-main" aria-pressed={selected} onClick={() => onSelect(r)}>
                    <span className="acc-card-top">
                      <span className="acc-card-name">{r.prepared_by_name || 'Staff'}</span>
                      <span className={`acc-status is-${r.status}`}>{r.status === 'submitted' ? 'Pending' : r.status}</span>
                    </span>
                    <span className="acc-card-meta">
                      <span className={`acc-shift${code ? '' : ' is-none'}`}>{code ?? 'No shift'}</span>
                      <span>{r.entries.length} row{r.entries.length === 1 ? '' : 's'}</span>
                      {headName && <span className="acc-card-head">→ {headName}</span>}
                    </span>
                    {(dup || r.is_sample) && (
                      <span className="acc-card-flags">
                        {dup && <span className="acc-dup-chip">Duplicate</span>}
                        {dup && <span className={`acc-dup-chip${dup.isSuggestedDelete ? '' : ' is-keep'}`}>{dup.isSuggestedDelete ? 'Extra' : 'Keep'}</span>}
                        {r.is_sample && <SampleBadge expiresAt={r.sample_expires_at} />}
                      </span>
                    )}
                  </button>
                  {canDelete && dup && (
                    <button
                      type="button"
                      className="acc-card-delete no-print"
                      aria-label={`Delete duplicate: ${r.prepared_by_name || 'Staff'} ${r.report_date}${code ? ` (${code})` : ''}`}
                      title="Delete this duplicate"
                      onClick={() => onDeleteDuplicate(r)}
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
