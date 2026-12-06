'use client';

import { useState } from 'react';
import { AlertBanner, SegmentedTabs } from '@/components/ui';
import {
  useActivitiesKpiData,
  type KpiArea,
  type KpiBreakdownItem,
  type KpiOp,
  type KpiShift,
} from '@/components/kpi/useActivitiesKpiData';
import KpiOperatorScorecard from '@/components/kpi/KpiOperatorScorecard';
import KpiGensetHealthCard from '@/components/kpi/KpiGensetHealthCard';

const BAR_TRACK_STYLE = { height: 8, background: 'var(--surface-muted)', borderRadius: 999, overflow: 'hidden' };

function BreakdownCard({
  title,
  emptyText,
  barColor,
  items,
}: {
  title: string;
  emptyText?: string;
  barColor: string;
  items: KpiBreakdownItem[];
}) {
  return (
    <div className="card card-pad stack-sm">
      <strong style={{ fontSize: 13.5 }}>{title}</strong>
      {items.length === 0 ? (
        <span className="text-secondary-sm">{emptyText}</span>
      ) : (
        items.map((item) => (
          <div key={item.key} className="stack-xs">
            <div className="row-between" style={{ fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>{item.label}</span>
              <span className="tabular-nums font-bold">{item.count}</span>
            </div>
            <div style={BAR_TRACK_STYLE}>
              <div style={{ width: `${item.pct}%`, height: '100%', background: barColor, borderRadius: 999 }} />
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export default function ActivitiesKpiTab(p: {
  anchorDate: string;
  operators: KpiOp[];
  areas: KpiArea[];
  shifts: KpiShift[];
}) {
  const [periodDays, setPeriodDays] = useState<7 | 30 | 90>(30);
  const kpi = useActivitiesKpiData({
    anchorDate: p.anchorDate,
    periodDays,
    operators: p.operators,
    areas: p.areas,
    shifts: p.shifts,
  });

  return (
    <div className="stack-md">
      <div className="row-between-wrap">
        <div>
          <strong style={{ fontSize: 15 }}>Performance &amp; Telemetry Scorecards</strong>
          <div className="text-secondary-sm">
            Window: <b>{kpi.startDate}</b> to <b>{p.anchorDate}</b>
            {kpi.loading && <span className="font-bold" style={{ marginLeft: 8, color: 'var(--accent)' }}>Loading window…</span>}
          </div>
        </div>
        <SegmentedTabs
          ariaLabel="KPI time window"
          size="sm"
          value={String(periodDays) as '7' | '30' | '90'}
          onChange={(v) => setPeriodDays(Number(v) as 7 | 30 | 90)}
          items={[
            { id: '7', label: '7 Days' },
            { id: '30', label: '30 Days' },
            { id: '90', label: '90 Days' },
          ]}
        />
      </div>

      {kpi.errMsg && <AlertBanner tone="danger">Could not load KPI metrics: {kpi.errMsg}</AlertBanner>}

      {kpi.loading && !kpi.hasDataset && (
        <div className="card card-pad-lg text-center text-secondary-sm">Loading {periodDays}-day KPI metrics…</div>
      )}

      <div className="grid-auto-md">
        <div className="card kpi-stat-card">
          <span className="stat-label">Activities Logged</span>
          <strong className="kpi-stat-value" style={{ color: 'var(--accent)' }}>{kpi.summary.totalActs}</strong>
          <span className="stat-sub">{kpi.summary.verified} verified ({kpi.summary.verifiedRate}%)</span>
        </div>
        <div className="card kpi-stat-card">
          <span className="stat-label">PM Compliance</span>
          <strong className="kpi-stat-value" style={{ color: 'var(--teal)' }}>{kpi.summary.pmsDone}/{kpi.summary.pmsTotal}</strong>
          <span className="stat-sub">
            {kpi.summary.pmsTotal > 0 ? Math.round((kpi.summary.pmsDone / kpi.summary.pmsTotal) * 100) : 100}% closed in window
          </span>
        </div>
        <div className="card kpi-stat-card">
          <span className="stat-label">Job Orders Closed</span>
          <strong className="kpi-stat-value" style={{ color: 'var(--violet)' }}>{kpi.summary.josDone}</strong>
          <span className="stat-sub">
            Avg TAT: {kpi.summary.avgJoTat !== null ? `${kpi.summary.avgJoTat} hrs` : '—'}
            {kpi.summary.joSlaCompliancePct !== null ? ` · ${kpi.summary.joSlaCompliancePct}% within SLA` : ''}
          </span>
        </div>
      </div>

      <div className="grid-auto-md">
        <BreakdownCard title="Activities by Operational Category" barColor="var(--accent)" items={kpi.categoryCounts} />
        <BreakdownCard
          title="Station / Area Activity Coverage"
          emptyText="No activities recorded in this period yet."
          barColor="var(--teal)"
          items={kpi.stationCounts}
        />
      </div>

      <KpiOperatorScorecard periodDays={periodDays} operatorRows={kpi.operatorRows} />

      <KpiGensetHealthCard
        gensetLogs={kpi.gensetLogs}
        gensetHealthCounts={kpi.gensetHealthCounts}
        gensets={kpi.gensets}
      />
    </div>
  );
}
