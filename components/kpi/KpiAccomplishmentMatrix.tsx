'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { formatShortDayDate } from '@/lib/date';
import {
  formatComplianceStatusLabel,
  formatComplianceStatusShort,
  type AccomplishmentComplianceStatus,
  type DailyAccomplishmentCheckItem,
  type KpiAccomplishmentMatrix as KpiMatrixData,
} from '@/lib/accomplishment-compliance';
import { sendAccomplishmentNudge } from '@/lib/notifications-api';

interface KpiAccomplishmentMatrixProps {
  matrix: KpiMatrixData;
}

function statusClass(status: AccomplishmentComplianceStatus): string {
  switch (status) {
    case 'checked':
      return 'is-checked';
    case 'submitted':
      return 'is-submitted';
    case 'returned':
      return 'is-returned';
    case 'draft':
      return 'is-draft';
    case 'missing_overdue':
      return 'is-missing';
    case 'in_grace':
      return 'is-grace';
  }
}

/**
 * Multi-day supervisor daily-checks matrix in KPI Analytics showing each active operator's
 * post-shift accomplishment status per day, direct click-to-open report links, and inline
 * detail + manual Nudge actions for missing, draft, or returned items.
 */
export default function KpiAccomplishmentMatrix({ matrix }: KpiAccomplishmentMatrixProps) {
  const [viewFilter, setViewFilter] = useState<'all' | 'attention'>('all');
  const [selectedCell, setSelectedCell] = useState<DailyAccomplishmentCheckItem | null>(null);
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const [nudgedKeys, setNudgedKeys] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ isError: boolean; text: string } | null>(null);

  const visibleRows = useMemo(() => {
    if (viewFilter === 'all') return matrix.rows;
    return matrix.rows.filter((row) =>
      matrix.dates.some((d) => {
        const c = row.cells[d];
        return (
          c &&
          (c.status === 'missing_overdue' ||
            c.status === 'draft' ||
            c.status === 'returned' ||
            c.status === 'submitted')
        );
      }),
    );
  }, [matrix.rows, matrix.dates, viewFilter]);

  async function handleNudge(item: DailyAccomplishmentCheckItem) {
    if (!item.userId || sendingKey) return;
    const cellId = `${item.key}:${item.date}`;
    setSendingKey(cellId);
    setFeedback(null);
    const res = await sendAccomplishmentNudge({
      targetUserId: item.userId,
      reportDate: item.date,
      shiftTypeId: item.shiftId,
    });
    setSendingKey(null);
    if (res.ok) {
      setNudgedKeys((prev) => ({ ...prev, [cellId]: true }));
      setFeedback({ isError: false, text: `Reminder sent to ${item.name} for ${formatShortDayDate(item.date)}.` });
    } else if (res.reason === 'cooldown') {
      setNudgedKeys((prev) => ({ ...prev, [cellId]: true }));
      setFeedback({ isError: false, text: res.error ?? `${item.name} was already reminded recently.` });
    } else {
      setFeedback({ isError: true, text: res.error ?? 'Could not send reminder.' });
    }
  }

  const selectedCellId = selectedCell ? `${selectedCell.key}:${selectedCell.date}` : '';

  return (
    <section className="card acc-matrix-section" aria-label="Daily accomplishment report compliance matrix">
      <div className="acc-checks-card">
        <div className="acc-checks-header">
          <div className="acc-checks-title-group">
            <strong className="u-font-size-14px">
              Daily Accomplishment Checks (Last {matrix.dates.length} Days)
            </strong>
            <div className="acc-checks-meta tabular-nums">
              <span>{matrix.summary.checked} checked</span>
              <span aria-hidden="true">·</span>
              <span>{matrix.summary.pendingReview} unapproved</span>
              <span aria-hidden="true">·</span>
              <span>{matrix.summary.returned} returned</span>
              <span aria-hidden="true">·</span>
              <span>{matrix.summary.missingOverdue + matrix.summary.draft} missing/draft</span>
            </div>
          </div>

          <div className="acc-filter-group" role="group" aria-label="Filter matrix rows">
            <button
              type="button"
              className={`acc-filter-btn${viewFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setViewFilter('all')}
            >
              All Active ({matrix.rows.length})
            </button>
            <button
              type="button"
              className={`acc-filter-btn${viewFilter === 'attention' ? ' is-active' : ''}`}
              onClick={() => setViewFilter('attention')}
            >
              Needs Attention
            </button>
          </div>
        </div>

        <div className="acc-matrix-legend">
          <span>
            <span className="acc-matrix-legend-code is-checked">OK</span>Checked
          </span>
          <span>
            <span className="acc-matrix-legend-code is-submitted">REV</span>Pending Review
          </span>
          <span>
            <span className="acc-matrix-legend-code is-returned">RET</span>Returned
          </span>
          <span>
            <span className="acc-matrix-legend-code is-draft">DRF</span>Draft
          </span>
          <span>
            <span className="acc-matrix-legend-code is-missing">MIS</span>Missing
          </span>
          <span>
            <span className="acc-matrix-legend-code">GRC</span>In 90m Grace
          </span>
        </div>

        {feedback && (
          <div
            role={feedback.isError ? 'alert' : 'status'}
            className={`acc-feedback-banner${feedback.isError ? ' is-err' : ''}`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      <div className="scroll-x">
        <table className="data-table data-table-sticky acc-matrix-table">
          <thead>
            <tr>
              <th>Operator</th>
              {matrix.dates.map((d) => (
                <th key={d} className="acc-matrix-date-col tabular-nums">
                  {formatShortDayDate(d)}
                </th>
              ))}
              <th className="text-right">Window Rate</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={matrix.dates.length + 2} className="text-center text-secondary-sm u-padding-20px">
                  {matrix.rows.length === 0
                    ? 'No real Lead/Logger activity logs recorded in this 7-day range.'
                    : 'All active employees are checked across this 7-day range.'}
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr key={row.operatorId}>
                  <td>
                    <div className="font-bold">{row.name}</div>
                    {row.position && <div className="text-secondary-xs acc-matrix-position">{row.position}</div>}
                  </td>
                  {matrix.dates.map((d) => {
                    const cell = row.cells[d];
                    if (!cell) {
                      return (
                        <td key={d} className="acc-matrix-cell">
                          <span className="acc-matrix-empty-dash" aria-label="No real logs">
                            —
                          </span>
                        </td>
                      );
                    }
                    const cls = statusClass(cell.status);
                    const shortLabel = formatComplianceStatusShort(cell.status);
                    const fullLabel = formatComplianceStatusLabel(cell.status);
                    const tooltip = `${cell.name} · ${d}${cell.shiftCode ? ` (${cell.shiftCode})` : ''} · ${cell.logCount} log${cell.logCount === 1 ? '' : 's'} · ${fullLabel}${cell.headRemarks ? ` — ${cell.headRemarks}` : ''}`;
                    const cellKey = `${cell.key}:${cell.date}`;
                    const isSelected = selectedCellId === cellKey;

                    if (cell.reportHref && cell.status !== 'returned') {
                      return (
                        <td key={d} className="acc-matrix-cell">
                          <Link
                            href={cell.reportHref}
                            className={`acc-matrix-cell-action ${cls}`}
                            title={`${tooltip} — click to open report`}
                            aria-label={`${cell.name} ${d}: ${fullLabel}, open report`}
                          >
                            {shortLabel}
                          </Link>
                        </td>
                      );
                    }

                    return (
                      <td key={d} className="acc-matrix-cell">
                        <button
                          type="button"
                          className={`acc-matrix-cell-action ${cls}${isSelected ? ' is-selected' : ''}`}
                          title={tooltip}
                          aria-label={`${cell.name} ${d}: ${fullLabel}, inspect details`}
                          aria-pressed={isSelected}
                          onClick={() => setSelectedCell(isSelected ? null : cell)}
                        >
                          {shortLabel}
                        </button>
                      </td>
                    );
                  })}
                  <td className="tabular-nums text-right u-white-space-nowrap">
                    {row.stats.loggedDays > 0 ? (
                      <>
                        {row.stats.submittedDays}/{row.stats.loggedDays}
                        {row.stats.compliancePct !== null && (
                          <span
                            className={
                              row.stats.compliancePct >= 90
                                ? 'acc-pct-ok'
                                : row.stats.compliancePct >= 70
                                  ? 'acc-pct-warn'
                                  : 'acc-pct-danger'
                            }
                          >
                            ({row.stats.compliancePct}%)
                          </span>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedCell && (
        <div className="acc-matrix-detail-bar" role="region" aria-label="Selected daily check actions">
          <div className="stack-xs">
            <div className="font-bold u-font-size-13px">
              {selectedCell.name} · {formatShortDayDate(selectedCell.date)}
              {selectedCell.shiftCode ? ` (${selectedCell.shiftCode})` : ''} —{' '}
              {formatComplianceStatusLabel(selectedCell.status)}
            </div>
            <div className="text-secondary-xs tabular-nums">
              {selectedCell.logCount} real {selectedCell.logCount === 1 ? 'log' : 'logs'} recorded as Lead/Logger
              {selectedCell.headRemarks ? ` · Return note: ${selectedCell.headRemarks}` : ''}
            </div>
          </div>
          <div className="acc-check-actions">
            {selectedCell.reportHref && (
              <Link href={selectedCell.reportHref} className="btn btn-primary btn-xs u-white-space-nowrap">
                Open Report ↗
              </Link>
            )}
            {selectedCell.operatorId && (
              <Link
                href={`/activities?d=${selectedCell.date}&op=${selectedCell.operatorId}`}
                className="btn btn-xs u-white-space-nowrap"
              >
                View Logs
              </Link>
            )}
            {selectedCell.canNudge && (
              nudgedKeys[selectedCellId] ? (
                <span className="acc-nudged-label">Nudged</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-xs u-white-space-nowrap"
                  disabled={sendingKey !== null}
                  onClick={() => void handleNudge(selectedCell)}
                >
                  {sendingKey === selectedCellId ? 'Sending…' : 'Nudge'}
                </button>
              )
            )}
            <button
              type="button"
              className="btn btn-xs"
              aria-label="Close check details"
              onClick={() => setSelectedCell(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
