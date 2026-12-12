'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui';
import { buildInboxReportHref } from '@/lib/accomplishment-compliance';
import type { KpiOperatorRow } from '@/components/kpi/useActivitiesKpiData';

const CARD_HEADER_BORDER = { borderBottom: '1px solid var(--border-light)' };

interface KpiOperatorScorecardProps {
  periodDays: 7 | 30 | 90;
  operatorRows: KpiOperatorRow[];
}

/** Renders the responsive Employee Performance Leaderboard table (desktop) and cards (mobile). */
export default function KpiOperatorScorecard({ periodDays, operatorRows }: KpiOperatorScorecardProps) {
  return (
    <div className="card">
      <div className="card-pad-sm" style={CARD_HEADER_BORDER}>
        <strong className="u-font-size-14px">Employee Performance Leaderboard ({periodDays}-Day Window)</strong>
      </div>
      <div className="responsive-table-wrap scroll-x">
        <table className="data-table data-table-sticky">
          <thead>
            <tr className="u-6663581">
              <th>Operator</th>
              <th className="text-right">Duty Days / Hrs</th>
              <th className="text-right">Activities (Verified)</th>
              <th className="text-right">Accomplishment</th>
              <th className="text-right">PM Done / Compliance</th>
              <th className="text-right">JOs Closed</th>
              <th className="text-right">Avg JO TAT / On-Time</th>
            </tr>
          </thead>
          <tbody>
            {operatorRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center text-secondary-sm u-padding-20px">
                  No operator KPI data found for this {periodDays}-day window.
                </td>
              </tr>
            ) : (
              operatorRows.map((r) => (
                <tr key={r.op.id}>
                  <td>
                    <div className="font-bold">{r.op.full_name}</div>
                    {r.op.position && <div className="text-secondary-xs">{r.op.position}</div>}
                  </td>
                  <td className="tabular-nums text-right u-white-space-nowrap">{r.dutyDays}d / {r.dutyHours}h</td>
                  <td className="tabular-nums text-right font-bold u-white-space-nowrap">
                    {r.actCount} <span className="text-secondary-xs" style={{ fontWeight: 400 }}>({r.verifiedActs} ✓)</span>
                  </td>
                  <td className="tabular-nums text-right u-white-space-nowrap">
                    {r.compliance && r.compliance.loggedDays > 0 ? (
                      <>
                        {r.compliance.submittedDays}/{r.compliance.loggedDays}
                        {r.compliance.compliancePct !== null && (
                          <span
                            className={
                              r.compliance.compliancePct >= 90
                                ? 'acc-pct-ok'
                                : r.compliance.compliancePct >= 70
                                  ? 'acc-pct-warn'
                                  : 'acc-pct-danger'
                            }
                          >
                            ({r.compliance.compliancePct}%)
                          </span>
                        )}
                        {(r.compliance.pendingReviewDays > 0 || r.compliance.returnedDays > 0) && (
                          <span className="acc-scorecard-sublinks">
                            {r.compliance.pendingReviewDays > 0 && r.compliance.latestPendingReportId && (
                              <Link
                                href={buildInboxReportHref(r.compliance.latestPendingReportId)}
                                className="acc-scorecard-link is-pending"
                                title="Open unapproved report pending head review"
                              >
                                {r.compliance.pendingReviewDays} rev ↗
                              </Link>
                            )}
                            {r.compliance.returnedDays > 0 && r.compliance.latestReturnedReportId && (
                              <Link
                                href={buildInboxReportHref(r.compliance.latestReturnedReportId)}
                                className="acc-scorecard-link is-returned"
                                title="Open returned accomplishment report"
                              >
                                {r.compliance.returnedDays} ret ↗
                              </Link>
                            )}
                          </span>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td
                    className="tabular-nums text-right u-white-space-nowrap"
                    title={`Planned & Done: ${r.plannedDonePms} · Unlisted Substitute Done: ${r.substituteDonePms} · Assigned Not Participating: ${r.missedAssignedPms}`}
                  >
                    {r.donePms}/{r.assignedPms}{' '}
                    {r.pmCompliance !== null && (
                      <span className="font-bold" style={{ marginLeft: 4, fontSize: 11, color: r.pmCompliance >= 80 ? 'var(--ok-fg)' : 'var(--warn-fg)' }}>
                        ({r.pmCompliance}%)
                      </span>
                    )}
                    {r.substituteDonePms > 0 && (
                      <span className="u-margin-left-4px"><Badge tone="warn" size="sm">+{r.substituteDonePms} sub</Badge></span>
                    )}
                  </td>
                  <td className="tabular-nums text-right u-white-space-nowrap">{r.doneJos}/{r.assignedJos}</td>
                  <td className="tabular-nums text-right u-white-space-nowrap">
                    {r.avgTatHours !== null ? `${r.avgTatHours}h` : '—'}
                    {r.onTimePct !== null && (
                      <span className="font-bold" style={{ marginLeft: 4, fontSize: 11, color: r.onTimePct >= 80 ? 'var(--ok-fg)' : 'var(--danger)' }}>
                        ({r.onTimePct}%)
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="responsive-cards kpi-leader-cards" style={{ padding: 10 }}>
        {operatorRows.length === 0 ? (
          <div className="text-center text-secondary-sm" style={{ padding: 16 }}>
            No operator KPI data found for this {periodDays}-day window.
          </div>
        ) : (
          operatorRows.map((r) => (
            <div key={r.op.id} className="card kpi-leader-card">
              <div className="kpi-leader-head">
                <div className="u-min-width-0">
                  <div className="font-bold truncate u-font-size-13-5px">{r.op.full_name}</div>
                  {r.op.position && <div className="text-secondary-xs truncate">{r.op.position}</div>}
                </div>
                <div className="tabular-nums text-right" style={{ fontSize: 12.5, flexShrink: 0 }} title="Activities logged (verified)">
                  <span className="font-bold">{r.actCount}</span>{' '}
                  <span className="text-secondary-xs">({r.verifiedActs} ✓)</span>
                </div>
              </div>
              <div className="kpi-leader-metrics">
                <div title="Duty days / hours">
                  <div className="text-secondary-xs">Duty</div>
                  <div className="font-bold tabular-nums">{r.dutyDays}d · {r.dutyHours}h</div>
                </div>
                <div title="Accomplishment reports submitted vs logged shift-days">
                  <div className="text-secondary-xs">Accomplishment</div>
                  <div className="font-bold tabular-nums">
                    {r.compliance && r.compliance.loggedDays > 0 ? (
                      <>
                        {r.compliance.submittedDays}/{r.compliance.loggedDays}
                        {r.compliance.compliancePct !== null && (
                          <span
                            className={
                              r.compliance.compliancePct >= 90
                                ? 'acc-pct-ok'
                                : r.compliance.compliancePct >= 70
                                  ? 'acc-pct-warn'
                                  : 'acc-pct-danger'
                            }
                          >
                            {r.compliance.compliancePct}%
                          </span>
                        )}
                        {r.compliance.returnedDays > 0 && r.compliance.latestReturnedReportId && (
                          <Link
                            href={buildInboxReportHref(r.compliance.latestReturnedReportId)}
                            className="acc-scorecard-link is-returned u-margin-left-4px"
                          >
                            {r.compliance.returnedDays} ret ↗
                          </Link>
                        )}
                        {r.compliance.pendingReviewDays > 0 && r.compliance.latestPendingReportId && (
                          <Link
                            href={buildInboxReportHref(r.compliance.latestPendingReportId)}
                            className="acc-scorecard-link is-pending u-margin-left-4px"
                          >
                            {r.compliance.pendingReviewDays} rev ↗
                          </Link>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
                <div title="PM tasks done / assigned, and compliance">
                  <div className="text-secondary-xs">PM done</div>
                  <div className="font-bold tabular-nums">
                    {r.donePms}/{r.assignedPms}
                    {r.pmCompliance !== null && (
                      <span style={{ marginLeft: 4, fontSize: 11, color: r.pmCompliance >= 80 ? 'var(--ok-fg)' : 'var(--warn-fg)' }}>
                        {r.pmCompliance}%
                      </span>
                    )}
                    {r.substituteDonePms > 0 && (
                      <span className="u-margin-left-4px"><Badge tone="warn" size="sm">+{r.substituteDonePms} sub</Badge></span>
                    )}
                  </div>
                </div>
                <div title="Job orders closed / assigned">
                  <div className="text-secondary-xs">JOs</div>
                  <div className="font-bold tabular-nums">{r.doneJos}/{r.assignedJos}</div>
                </div>
                {/* Turnaround only appears once a job order has actually been closed, instead of a row of dashes. */}
                {(r.avgTatHours !== null || r.onTimePct !== null) && (
                  <div title="Average job order turnaround / on-time rate">
                    <div className="text-secondary-xs">JO TAT</div>
                    <div className="font-bold tabular-nums">
                      {r.avgTatHours !== null ? `${r.avgTatHours}h` : '—'}
                      {r.onTimePct !== null && (
                        <span style={{ marginLeft: 4, fontSize: 11, color: r.onTimePct >= 80 ? 'var(--ok-fg)' : 'var(--danger)' }}>
                          {r.onTimePct}%
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
