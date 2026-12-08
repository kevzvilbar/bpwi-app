'use client';

import { Badge } from '@/components/ui';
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
        <strong style={{ fontSize: 14 }}>Employee Performance Leaderboard ({periodDays}-Day Window)</strong>
      </div>
      <div className="responsive-table-wrap scroll-x">
        <table className="data-table data-table-sticky">
          <thead>
            <tr style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
              <th>Operator</th>
              <th className="text-right">Duty Days / Hrs</th>
              <th className="text-right">Activities (Verified)</th>
              <th className="text-right">PM Done / Compliance</th>
              <th className="text-right">JOs Closed</th>
              <th className="text-right">Avg JO TAT / On-Time</th>
            </tr>
          </thead>
          <tbody>
            {operatorRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center text-secondary-sm" style={{ padding: 20 }}>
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
                  <td className="tabular-nums text-right" style={{ whiteSpace: 'nowrap' }}>{r.dutyDays}d / {r.dutyHours}h</td>
                  <td className="tabular-nums text-right font-bold" style={{ whiteSpace: 'nowrap' }}>
                    {r.actCount} <span className="text-secondary-xs" style={{ fontWeight: 400 }}>({r.verifiedActs} ✓)</span>
                  </td>
                  <td
                    className="tabular-nums text-right"
                    style={{ whiteSpace: 'nowrap' }}
                    title={`Planned & Done: ${r.plannedDonePms} · Unlisted Substitute Done: ${r.substituteDonePms} · Assigned Not Participating: ${r.missedAssignedPms}`}
                  >
                    {r.donePms}/{r.assignedPms}{' '}
                    {r.pmCompliance !== null && (
                      <span className="font-bold" style={{ marginLeft: 4, fontSize: 11, color: r.pmCompliance >= 80 ? 'var(--ok-fg)' : 'var(--warn-fg)' }}>
                        ({r.pmCompliance}%)
                      </span>
                    )}
                    {r.substituteDonePms > 0 && (
                      <span style={{ marginLeft: 4 }}><Badge tone="warn" size="sm">+{r.substituteDonePms} sub</Badge></span>
                    )}
                  </td>
                  <td className="tabular-nums text-right" style={{ whiteSpace: 'nowrap' }}>{r.doneJos}/{r.assignedJos}</td>
                  <td className="tabular-nums text-right" style={{ whiteSpace: 'nowrap' }}>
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
                <div style={{ minWidth: 0 }}>
                  <div className="font-bold truncate" style={{ fontSize: 13.5 }}>{r.op.full_name}</div>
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
                      <span style={{ marginLeft: 4 }}><Badge tone="warn" size="sm">+{r.substituteDonePms} sub</Badge></span>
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
