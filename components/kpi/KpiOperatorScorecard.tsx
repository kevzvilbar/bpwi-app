'use client';

import Link from 'next/link';
import { Badge, StatStrip, type StatStripItem } from '@/components/ui';
import { buildInboxReportHref } from '@/lib/accomplishment-compliance';
import type { KpiOperatorRow } from '@/components/kpi/useActivitiesKpiData';

const CARD_HEADER_BORDER = { borderBottom: '1px solid var(--border-light)' };

interface KpiOperatorScorecardProps {
  periodDays: 7 | 30 | 90;
  operatorRows: KpiOperatorRow[];
}

function tone(pct: number | null, good: number, fair: number): 'default' | 'ok' | 'warn' | 'danger' {
  if (pct === null) return 'default';
  return pct >= good ? 'ok' : pct >= fair ? 'warn' : 'danger';
}

/** The four per-operator figures shown in a phone leaderboard card, in the app's StatStrip format. */
function leaderStats(r: KpiOperatorRow): StatStripItem[] {
  const acc = r.compliance && r.compliance.loggedDays > 0 ? r.compliance : null;
  return [
    { label: 'Duty', title: 'Duty days / hours', value: `${r.dutyDays}d`, detail: `${r.dutyHours}h` },
    {
      label: 'Accomplishment',
      title: 'Accomplishment reports submitted vs logged shift-days',
      value: acc ? `${acc.submittedDays}/${acc.loggedDays}` : '—',
      tone: tone(acc?.compliancePct ?? null, 90, 70),
      detail: acc && (
        <>
          {acc.compliancePct !== null && <span>{acc.compliancePct}%</span>}
          {acc.returnedDays > 0 && acc.latestReturnedReportId && (
            <Link href={buildInboxReportHref(acc.latestReturnedReportId)} className="kpi-leader-link acc-scorecard-link is-returned">
              {acc.returnedDays} ret ↗
            </Link>
          )}
          {acc.pendingReviewDays > 0 && acc.latestPendingReportId && (
            <Link href={buildInboxReportHref(acc.latestPendingReportId)} className="kpi-leader-link acc-scorecard-link is-pending">
              {acc.pendingReviewDays} rev ↗
            </Link>
          )}
        </>
      ),
    },
    {
      label: 'PM done',
      title: 'PM tasks done / assigned, and compliance',
      value: `${r.donePms}/${r.assignedPms}`,
      tone: tone(r.pmCompliance, 80, 0),
      detail: (
        <>
          {r.pmCompliance !== null && <span>{r.pmCompliance}%</span>}
          {r.substituteDonePms > 0 && <Badge tone="warn" size="sm">+{r.substituteDonePms} sub</Badge>}
        </>
      ),
    },
    {
      label: 'Job orders',
      title: 'Job orders closed / assigned, average turnaround and on-time rate',
      value: `${r.doneJos}/${r.assignedJos}`,
      // Turnaround only appears once a job order has actually been closed, instead of a row of dashes.
      detail: (r.avgTatHours !== null || r.onTimePct !== null) && (
        <>
          <span>JO TAT</span> <span>{r.avgTatHours !== null ? `${r.avgTatHours}h` : '—'}</span>
          {r.onTimePct !== null && <span> · {r.onTimePct}% on time</span>}
        </>
      ),
    },
  ];
}

/** Renders the responsive Employee Performance Leaderboard table (desktop) and cards (mobile). */
export default function KpiOperatorScorecard({ periodDays, operatorRows }: KpiOperatorScorecardProps) {
  return (
    <div className="card">
      <div className="card-pad-sm" style={CARD_HEADER_BORDER}>
        <strong className="u-font-size-14px">Employee Performance Leaderboard ({periodDays}-Day Window)</strong>
        <div className="text-secondary-xs">Ranked by activities + PMs done + job orders closed</div>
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
                    {r.actCount} <span className="text-secondary-xs x-1c653f">({r.verifiedActs} ✓)</span>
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
                      <span className={`font-bold ${r.pmCompliance >= 80 ? 'x-bbdb20' : 'x-0343fc'}`}>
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
                      <span className={`font-bold ${r.onTimePct >= 80 ? 'x-bbdb20' : 'x-955579'}`}>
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
      <div className="responsive-cards kpi-leader-cards">
        {operatorRows.length === 0 ? (
          <div className="text-center text-secondary-sm x-872b66">
            No operator KPI data found for this {periodDays}-day window.
          </div>
        ) : (
          operatorRows.map((r) => {
            // Ties share a rank, so equal output is never ordered by name alone.
            const rank = 1 + operatorRows.filter((o) => o.totalOutput > r.totalOutput).length;
            return (
              <article key={r.op.id} className="kpi-leader-card">
                <header className="kpi-leader-head">
                  <span className={`kpi-leader-rank${rank === 1 && r.totalOutput > 0 ? ' is-top' : ''}`} aria-label={`Rank ${rank}`}>
                    {rank}
                  </span>
                  <div className="kpi-leader-who">
                    <div className="font-bold u-font-size-14px">{r.op.full_name}</div>
                    <div className="text-secondary-xs">
                      {r.actCount} {r.actCount === 1 ? 'activity' : 'activities'} · {r.verifiedActs} verified
                    </div>
                  </div>
                  <div className="kpi-leader-score" title="Activities + PMs done + job orders closed">
                    <strong className="stat-strip-value tabular-nums">{r.totalOutput}</strong>
                    <span className="stat-strip-label">Output</span>
                  </div>
                </header>
                <StatStrip ariaLabel={`${r.op.full_name} performance`} items={leaderStats(r)} />
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
