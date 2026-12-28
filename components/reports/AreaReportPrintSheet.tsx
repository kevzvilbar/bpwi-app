'use client';

import PressureReport from './PressureReport';
import { useState, type ReactNode } from 'react';
import type {
  AreaMetricChanges,
  AreaReport,
  AreaReportSection,
  MetricChange,
  PaviaAreaOpsReport,
  WakeboardAreaOpsReport,
} from '@/lib/area-report';
import { ACTIVITY_TYPE_MAP } from '@/lib/activity-types';
import { buildPrintDocumentTitle } from '@/lib/print-document';
import PrintableDocumentShell from '@/components/PrintableDocumentShell';
import {
  AreaComparison,
  HeroBand,
  PaviaVisuals,
  SectionVisuals,
  WakeboardVisuals,
} from '@/components/reports/AreaReportVisuals';

interface AreaReportPrintSheetProps {
  report: AreaReport;
  orgName: string;
  preparedBy: string;
  generatedLabel: string;
  includeCosts: boolean;
  onBackToOptions: () => void;
  onClose: () => void;
}

function fmtNum(n: number, decimals = 0): string {
  return n.toLocaleString('en-PH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtPhp(n: number): string {
  return `₱${fmtNum(n, 2)}`;
}

function fmtDelta(ch: MetricChange, unit = '', decimals = 0): string {
  if (ch.delta === 0) return 'no change';
  const sign = ch.delta > 0 ? '+' : '−';
  const absVal = `${fmtNum(Math.abs(ch.delta), decimals)}${unit ? ` ${unit}` : ''}`;
  return ch.pct === null ? `${sign}${absVal}` : `${sign}${absVal} (${sign}${Math.abs(ch.pct)}%)`;
}

function deltaToneClass(ch: MetricChange, invertBad = false): string {
  if (ch.delta === 0) return '';
  if (invertBad) return ch.delta > 0 ? ' is-bad' : ' is-good';
  return ch.delta > 0 ? ' is-good' : ' is-warn';
}

function columnLabels(kind: AreaReport['period']['kind']): { cur: string; prev: string; titleWord: string } {
  if (kind === 'month') return { cur: 'This month', prev: 'Last month', titleWord: 'Monthly Area Report' };
  if (kind === 'custom') return { cur: 'Selected range', prev: 'Prior range', titleWord: 'Area Report' };
  return { cur: 'This week', prev: 'Last week', titleWord: 'Weekly Area Report' };
}

function KpiGrid({ cur, changes }: { cur: AreaReportSection['current']; changes: AreaMetricChanges }) {
  const pmLabel = cur.pm.completionPct !== null ? `${cur.pm.done} of ${cur.pm.scheduled} · ${cur.pm.completionPct}%` : `${cur.pm.done} of ${cur.pm.scheduled} · —`;
  const cards = [
    { label: 'Activity logs', val: fmtNum(cur.activities.total), ch: changes.activitiesTotal, invert: false },
    { label: 'Job orders completed', val: fmtNum(cur.jobOrders.completed), ch: changes.jobOrdersCompleted, invert: false },
    { label: 'Overdue job orders', val: fmtNum(cur.jobOrders.overdue), ch: changes.jobOrdersOverdue, invert: true },
    { label: 'PM done', val: pmLabel, ch: changes.pmDone, invert: false, neutral: cur.pm.completionPct === 100 },
    { label: 'Incident reports', val: fmtNum(cur.incidents.total), ch: changes.incidents, invert: true },
    { label: 'Shutdowns', val: fmtNum(cur.outages.shutdowns), ch: changes.shutdowns, invert: true },
  ];
  return (
    <div className="ar-kpi-grid">
      {cards.map((c) => (
        <div key={c.label} className="ar-kpi-card">
          <span className="ar-kpi-label">{c.label}</span>
          <strong className="ar-kpi-val">{c.val}</strong>
          <span className={`ar-kpi-delta${'neutral' in c && c.neutral ? '' : deltaToneClass(c.ch, c.invert)}`}>{fmtDelta(c.ch)}</span>
        </div>
      ))}
    </div>
  );
}

function PaviaOpsBlock({
  ops,
  cols,
}: {
  ops: PaviaAreaOpsReport;
  cols: { cur: string; prev: string };
}) {
  const c = ops.current;
  const p = ops.previous;
  const notRead = (curV: number, prevV: number) => curV === 0 && prevV === 0;
  const notLikeForLike = p.daysWithReadings > 0 && c.daysWithReadings !== p.daysWithReadings;
  const prodRows = [
    { label: 'Water produced', cv: `${fmtNum(c.producedM3, 1)} m³`, pv: `${fmtNum(p.producedM3, 1)} m³`, ch: ops.changes.producedM3, u: 'm³', d: 1 },
    { label: 'Distributed', cv: `${fmtNum(c.distributedM3, 1)} m³`, pv: `${fmtNum(p.distributedM3, 1)} m³`, ch: ops.changes.distributedM3, u: 'm³', d: 1 },
    { label: 'Raw water intake', cv: `${fmtNum(c.intakeM3, 1)} m³`, pv: `${fmtNum(p.intakeM3, 1)} m³`, ch: ops.changes.intakeM3, u: 'm³', d: 1 },
    { label: 'Power used', cv: `${fmtNum(c.powerKwh, 1)} kWh`, pv: `${fmtNum(p.powerKwh, 1)} kWh`, ch: ops.changes.powerKwh, u: 'kWh', d: 1 },
    { label: 'Backwash water', cv: `${fmtNum(c.backwashM3, 1)} m³`, pv: `${fmtNum(p.backwashM3, 1)} m³`, ch: ops.changes.backwashM3, u: 'm³', d: 1 },
    { label: 'Backwash runs', cv: fmtNum(c.backwashRuns), pv: fmtNum(p.backwashRuns), ch: ops.changes.backwashRuns, u: '', d: 0 },
    { label: 'Genset diesel', cv: `${fmtNum(c.gensetDieselL, 1)} L`, pv: `${fmtNum(p.gensetDieselL, 1)} L`, ch: ops.changes.gensetDieselL, u: 'L', d: 1 },
  ];
  const chemRows = [
    { label: 'PAC', cv: `${fmtNum(c.pacKg, 1)} kg`, pv: `${fmtNum(p.pacKg, 1)} kg`, ch: ops.changes.pacKg, u: 'kg', d: 1 },
    { label: 'Polymer', cv: `${fmtNum(c.polymerKg, 2)} kg`, pv: `${fmtNum(p.polymerKg, 2)} kg`, ch: ops.changes.polymerKg, u: 'kg', d: 2 },
    { label: 'Chlorine, granular', cv: `${fmtNum(c.chlorineGranularKg, 1)} kg`, pv: `${fmtNum(p.chlorineGranularKg, 1)} kg`, ch: ops.changes.chlorineGranularKg, u: 'kg', d: 1 },
    { label: 'Chlorine, liquid', cv: `${fmtNum(c.chlorineLiquidL, 1)} L`, pv: `${fmtNum(p.chlorineLiquidL, 1)} L`, ch: ops.changes.chlorineLiquidL, u: 'L', d: 1 },
    { label: 'Chlorine reagent', cv: `${fmtNum(c.chlorineReagentPcs)} pcs`, pv: `${fmtNum(p.chlorineReagentPcs)} pcs`, ch: ops.changes.chlorineReagentPcs, u: 'pcs', d: 0 },
    { label: 'Bag filters, new (5 µm)', cv: fmtNum(c.bagFiltersNew), pv: fmtNum(p.bagFiltersNew), ch: ops.changes.bagFiltersNew, u: '', d: 0 },
    { label: 'Bag filters, washed', cv: fmtNum(c.bagFiltersWashed), pv: fmtNum(p.bagFiltersWashed), ch: ops.changes.bagFiltersWashed, u: '', d: 0 },
  ];

  return (
    <div className="ar-block">
      <h3 className="ar-block-title">Pavia Plant operations</h3>
      <p className="ar-block-note">
        From Pavia Plant meter readings and logs ({c.daysWithReadings} day{c.daysWithReadings === 1 ? '' : 's'} with meter readings). Figures match the Pavia Plant Ops screen.
      </p>
      {notLikeForLike && (
        <p className="ar-unassigned-note">
          <strong>Not like-for-like:</strong> {c.daysWithReadings} meter-reading day{c.daysWithReadings === 1 ? '' : 's'} this period vs {p.daysWithReadings} in the comparison period. Compare per-day figures before reading the change as a trend.
        </p>
      )}
      <div className="ar-two-col is-stacked">
        <div>
          <div className="ar-subtable-head">Production and energy</div>
          <table className="ar-table">
            <thead>
              <tr><th>Metric</th><th className="num">{cols.cur}</th><th className="num">{cols.prev}</th><th className="num">Change</th></tr>
            </thead>
            <tbody>
              {prodRows.map((r) => (
                <tr key={r.label}>
                  <td>{r.label}</td>
                  {(r.label === 'Distributed' || r.label === 'Raw water intake') && notRead(r.ch.current, r.ch.previous) ? (
                    <><td className="num bold">—</td><td className="num muted">—</td><td className="num muted">meter not read</td></>
                  ) : (
                    <><td className="num bold">{r.cv}</td><td className="num muted">{r.pv}</td><td className="num muted">{fmtDelta(r.ch, r.u, r.d)}</td></>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <div className="ar-subtable-head">Chemicals and bag filters</div>
          <table className="ar-table">
            <thead>
              <tr><th>Metric</th><th className="num">{cols.cur}</th><th className="num">{cols.prev}</th><th className="num">Change</th></tr>
            </thead>
            <tbody>
              {chemRows.map((r) => (
                <tr key={r.label}>
                  <td>{r.label}</td>
                  <td className="num bold">{r.cv}</td>
                  <td className="num muted">{r.pv}</td>
                  <td className="num muted">{fmtDelta(r.ch, r.u, r.d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {c.costs && (
        <div className="ar-cost-band" aria-label="Pavia Plant production cost summary">
          <div className="ar-cost-item"><span>Chemicals</span><strong>{fmtPhp(c.costs.chemicalPhp)}</strong></div>
          <div className="ar-cost-item"><span>Bag Filters</span><strong>{fmtPhp(c.costs.bagFilterPhp)}</strong></div>
          <div className="ar-cost-item"><span>Grid Power</span><strong>{fmtPhp(c.costs.powerPhp)}</strong></div>
          <div className="ar-cost-item"><span>Genset Diesel</span><strong>{fmtPhp(c.costs.dieselPhp)}</strong></div>
          <div className="ar-cost-item"><span>Total Production</span><strong>{fmtPhp(c.costs.totalPhp)}</strong></div>
          <div className="ar-cost-item"><span>Cost / m³</span><strong>{c.costs.costPerM3Php !== null ? fmtPhp(c.costs.costPerM3Php) : '—'}</strong></div>
        </div>
      )}
    </div>
  );
}

function WakeboardOpsBlock({
  ops,
  cols,
}: {
  ops: WakeboardAreaOpsReport;
  cols: { cur: string; prev: string };
}) {
  const c = ops.current;
  const p = ops.previous;
  const rows = [
    { label: 'Backwash water', cv: `${fmtNum(c.backwashM3, 1)} m³`, pv: `${fmtNum(p.backwashM3, 1)} m³`, ch: ops.changes.backwashM3, u: 'm³', d: 1 },
    { label: 'Backwash runs', cv: fmtNum(c.backwashRuns), pv: fmtNum(p.backwashRuns), ch: ops.changes.backwashRuns, u: '', d: 0 },
    { label: 'Chlorine, granular', cv: `${fmtNum(c.chlorineGranularKg, 1)} kg`, pv: `${fmtNum(p.chlorineGranularKg, 1)} kg`, ch: ops.changes.chlorineGranularKg, u: 'kg', d: 1 },
    { label: 'Chlorine, liquid', cv: `${fmtNum(c.chlorineLiquidL, 1)} L`, pv: `${fmtNum(p.chlorineLiquidL, 1)} L`, ch: ops.changes.chlorineLiquidL, u: 'L', d: 1 },
    { label: 'Chlorine reagent', cv: `${fmtNum(c.chlorineReagentPcs)} pcs`, pv: `${fmtNum(p.chlorineReagentPcs)} pcs`, ch: ops.changes.chlorineReagentPcs, u: 'pcs', d: 0 },
    { label: 'Bag filters, new', cv: fmtNum(c.bagFiltersNew), pv: fmtNum(p.bagFiltersNew), ch: ops.changes.bagFiltersNew, u: '', d: 0 },
    { label: 'Bag filters, washed', cv: fmtNum(c.bagFiltersWashed), pv: fmtNum(p.bagFiltersWashed), ch: ops.changes.bagFiltersWashed, u: '', d: 0 },
    { label: 'Genset diesel', cv: `${fmtNum(c.gensetDieselL, 1)} L`, pv: `${fmtNum(p.gensetDieselL, 1)} L`, ch: ops.changes.gensetDieselL, u: 'L', d: 1 },
  ];
  return (
    <div className="ar-block">
      <h3 className="ar-block-title">Wakeboard Plant operations</h3>
      <table className="ar-table">
        <thead>
          <tr><th>Metric</th><th className="num">{cols.cur}</th><th className="num">{cols.prev}</th><th className="num">Change</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              <td className="num bold">{r.cv}</td>
              <td className="num muted">{r.pv}</td>
              <td className="num muted">{fmtDelta(r.ch, r.u, r.d)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WaterQualityAndLossBlock({ sec }: { sec: AreaReportSection }) {
  const wq = sec.current.waterQuality;
  const wl = sec.current.waterLoss;
  return (
    <div className="ar-two-col">
      <div className="ar-block">
        <h3 className="ar-block-title">Water Quality Summary</h3>
        <table className="ar-table">
          <tbody>
            <tr><td>Samples with WQ readings</td><td className="num bold">{fmtNum(wq.samples)}</td></tr>
            <tr><td>Raw turbidity (avg / peak)</td><td className="num">{wq.rawTurbAvg !== null ? `${fmtNum(wq.rawTurbAvg, 2)} / ${fmtNum(wq.rawTurbMax ?? 0, 2)} NTU` : '—'}</td></tr>
            <tr><td>Treated / site turbidity (avg / peak)</td><td className="num bold">{wq.prodTurbAvg !== null ? `${fmtNum(wq.prodTurbAvg, 2)} / ${fmtNum(wq.prodTurbMax ?? 0, 2)} NTU` : '—'}</td></tr>
            <tr><td>PNSDW turbidity exceedances (&gt; 5 NTU)</td><td className="num bold">{fmtNum(wq.prodTurbExceedances)}</td></tr>
            <tr><td>Free Cl₂ range ({wq.freeCl2Samples} samples)</td><td className="num">{wq.freeCl2Min !== null ? `${fmtNum(wq.freeCl2Min, 2)} – ${fmtNum(wq.freeCl2Max ?? 0, 2)} mg/L` : '—'}</td></tr>
            <tr><td>Peak TDS / exceedances (&gt; 600 ppm)</td><td className="num">{wq.tdsMax !== null ? `${fmtNum(wq.tdsMax)} ppm (${wq.tdsExceedances})` : '—'}</td></tr>
          </tbody>
        </table>
      </div>
      <div className="ar-block">
        <h3 className="ar-block-title">Water Loss (Backwash &amp; Flushing)</h3>
        <table className="ar-table">
          <tbody>
            <tr><td>Filter backwash</td><td className="num bold">{fmtNum(wl.backwashM3, 1)} m³ ({fmtNum(wl.backwashRuns)} runs)</td></tr>
            <tr><td>Line / main flushing</td><td className="num bold">{fmtNum(wl.flushingM3, 1)} m³ ({fmtNum(wl.flushingRuns)} runs)</td></tr>
            <tr><td>Total non-revenue operational loss</td><td className="num bold">{fmtNum(wl.totalM3, 1)} m³</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SectionDetailTables({ sec }: { sec: AreaReportSection }) {
  const { activities, jobOrders, pm, incidents, outages, connections } = sec.current;
  const actEntries = Object.entries(activities.byType).sort((a, b) => b[1] - a[1]);
  const subUnitEntries = Object.entries(connections.bySubUnit).sort((a, b) => a[0].localeCompare(b[0]));

  return (
    <div className="ar-two-col">
      <div className="ar-block">
        <h3 className="ar-block-title">Activities &amp; Maintenance</h3>
        <table className="ar-table">
          <tbody>
            {actEntries.length === 0 && (
              <tr><td className="muted">No non-draft field activities in this period.</td></tr>
            )}
            {actEntries.map(([type, count]) => (
              <tr key={type}>
                <td>{ACTIVITY_TYPE_MAP[type] ?? type.replace(/_/g, ' ')}</td>
                <td className="num bold">{fmtNum(count)}</td>
              </tr>
            ))}
            {activities.flagged > 0 && (
              <tr><td className="muted">Flagged for review (included above)</td><td className="num bold">{fmtNum(activities.flagged)}</td></tr>
            )}
            <tr><td>PM Plan (Done / Postponed / Planned)</td><td className="num bold">{pm.done} / {pm.postponed} / {pm.planned} ({pm.scheduled} total)</td></tr>
          </tbody>
        </table>
      </div>
      <div className="ar-block">
        <h3 className="ar-block-title">Job Orders, Incidents &amp; Connections</h3>
        <table className="ar-table">
          <tbody>
            <tr><td>Job orders (Opened / Completed / Open)</td><td className="num bold">{jobOrders.opened} / {jobOrders.completed} / {jobOrders.openAtEnd}</td></tr>
            <tr><td>Incidents (Noted / Pending / Returned)</td><td className="num bold">{incidents.noted} / {incidents.pendingNote} / {incidents.returned}</td></tr>
            <tr><td>Outages (Shutdowns / Restorations)</td><td className="num bold">{outages.shutdowns} / {outages.restorations}</td></tr>
            {(outages.ongoingCount > 0 || outages.restoredMs > 0) && <>
              <tr><td>Downtime · restored</td><td className="num bold">{(outages.restoredMs / 3600000).toFixed(2)} h</td></tr>
              <tr><td>Downtime · ongoing at cutoff ({outages.ongoingCount})</td><td className="num bold">{(outages.ongoingMs / 3600000).toFixed(2)} h</td></tr>
            </>}
            {subUnitEntries.map(([unit, c]) => (
              <tr key={unit}>
                <td>{unit} (Disc / Reconn)</td>
                <td className="num bold">{c.disconnections} / {c.reconnections}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OutageHistory({ sec }: { sec: AreaReportSection }) {
  const { events } = sec.current.outages;
  if (!events.length) return null;
  return (
    <div className="ar-block">
      <h3 className="ar-block-title">Shutdowns &amp; restorations · {sec.label}</h3>
      <table className="ar-table ar-events">
        <thead>
          <tr><th scope="col">Date</th><th scope="col">Site</th><th scope="col">Event</th><th scope="col">Cause or action</th></tr>
        </thead>
        <tbody>
          {events.map((ev, i) => (
            <tr key={i}>
              <td>{ev.date}</td>
              <td>{ev.site || '—'}</td>
              <td className={ev.event === 'shutdown' ? 'is-down' : 'is-restored'}>
                {ev.event === 'shutdown' ? 'Shutdown' : 'Restoration'}
              </td>
              <td>{ev.cause || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AreaSection({
  sec,
  pageBreak,
  extra,
  visuals,
  cols,
}: {
  sec: AreaReportSection;
  pageBreak: boolean;
  extra?: ReactNode;
  visuals?: ReactNode;
  cols: { cur: string; prev: string };
}) {
  return (
    <section className={`ar-section${pageBreak ? ' has-page-break' : ''}`}>
      <div className="ar-section-head">
        <h2>{sec.label}</h2>
        <span className="ar-section-badge">{sec.kind === 'combined' ? 'Combined Summary' : sec.kind === 'plant' ? 'Plant Operations' : 'Service Area'}</span>
      </div>
      <KpiGrid cur={sec.current} changes={sec.changes} />
      {visuals !== undefined && <SectionVisuals sec={sec} cols={cols} />}
      {visuals}
      {extra}
      {sec.current.wells.length > 0 && <div className="ar-block">
        <h3 className="ar-block-title">Well production · Verified intervals (m³)</h3>
        <table className="ar-table"><thead><tr><th>Well</th><th>Volume</th><th>Intervals excluded</th></tr></thead>
          <tbody>{[...new Set(sec.current.wells.map(r => r.site))].map(site => {
            const rows = sec.current.wells.filter(r => r.site === site);
            const valid = rows.filter(r => r.volume_m3 != null);
            return <tr key={site}><td>{site}</td><td>{valid.length ? valid.reduce((n,r) => n + (r.volume_m3 ?? 0),0).toFixed(3) : '—'}</td>
              <td>{rows.length-valid.length}</td></tr>;
          })}</tbody>
        </table>
        <small>Excludes missing baselines, meter changes, unverified readings and intervals crossing the period boundary.</small>
      </div>}
      <PressureReport sec={sec} />
      <WaterQualityAndLossBlock sec={sec} />
      <SectionDetailTables sec={sec} />
      <OutageHistory sec={sec} />
    </section>
  );
}

export default function AreaReportPrintSheet({
  report,
  orgName,
  preparedBy,
  generatedLabel,
  includeCosts,
  onBackToOptions,
  onClose,
}: AreaReportPrintSheetProps) {
  const cols = columnLabels(report.period.kind);
  const [showCharts, setShowCharts] = useState(true);
  const selectedNames = report.sections.map((s) => s.label).join(', ');
  const docTitle = buildPrintDocumentTitle(['Area_Report', report.areas.join('-'), report.period.start, report.period.end]);
  const unassignedCount =
    report.unassigned.current.activities.total +
    report.unassigned.current.jobOrders.opened +
    report.unassigned.current.pm.scheduled +
    report.unassigned.current.incidents.total;

  return (
    <PrintableDocumentShell
      ariaLabel="Area Report PDF preview"
      previewTitle={`${cols.titleWord} — ${report.period.label}`}
      documentTitle={docTitle}
      pagePreset="a4-portrait"
      maxWidth={860}
      compactPrint
      headerExtra={
        <>
          <button
            type="button"
            className="btn btn-sm"
            aria-pressed={showCharts}
            onClick={() => setShowCharts((v) => !v)}
          >
            Charts: {showCharts ? 'On' : 'Off'}
          </button>
          <button type="button" className="btn btn-sm" onClick={onBackToOptions}>
            Change options
          </button>
        </>
      }
      onClose={onClose}
    >
      <div className={`ar-sheet${showCharts ? ' has-charts' : ''}`}>
        <header className="ar-masthead">
          <div>
            <div className="ar-org-kicker">{orgName || 'BP Waterworks, Inc.'}</div>
            <h1 className="ar-report-title">{cols.titleWord} — {selectedNames}</h1>
            <div className="ar-report-sub">
              Period: <strong>{report.period.start}</strong> to <strong>{report.period.end}</strong> · Compared against {report.previousPeriod.label}
            </div>
          </div>
          <div className="ar-masthead-meta">
            <strong>Area Operations Report</strong>
            <div>{report.period.label}</div>
            <div>Generated: {generatedLabel}</div>
            <div>Costs: {includeCosts ? 'Included (₱)' : 'Hidden'}</div>
          </div>
        </header>

        {showCharts && <HeroBand report={report} />}
        {showCharts && <AreaComparison sections={report.sections} />}

        {report.combined && (
          <AreaSection
            sec={report.combined}
            pageBreak={false}
            cols={cols}
            visuals={showCharts ? null : undefined}
          />
        )}

        {report.sections.map((sec, idx) => (
          <AreaSection
            key={sec.area}
            sec={sec}
            pageBreak={Boolean(report.combined) || idx > 0}
            cols={cols}
            visuals={
              showCharts ? (
                <>
                  {sec.area === 'PAVIA' && report.paviaOps && <PaviaVisuals ops={report.paviaOps} cols={cols} />}
                  {sec.area === 'WAKEBOARD' && report.wakeboardOps && <WakeboardVisuals ops={report.wakeboardOps} cols={cols} />}
                </>
              ) : undefined
            }
            extra={
              <>
                {sec.area === 'PAVIA' && report.paviaOps && <PaviaOpsBlock ops={report.paviaOps} cols={cols} />}
                {sec.area === 'WAKEBOARD' && report.wakeboardOps && <WakeboardOpsBlock ops={report.wakeboardOps} cols={cols} />}
              </>
            }
          />
        ))}

        {unassignedCount > 0 && (
          <div className="ar-unassigned-note">
            <strong>Unassigned records in period ({unassignedCount}):</strong>{' '}
            {report.unassigned.current.activities.total} activities, {report.unassigned.current.jobOrders.opened} opened JOs,{' '}
            {report.unassigned.current.pm.scheduled} PM tasks, {report.unassigned.current.incidents.total} incidents had no site/account area match.
          </div>
        )}

        <footer className="ar-footer">
          <span>Prepared by: {preparedBy || 'Supervisor'}</span>
          <span>{orgName || 'BP Waterworks, Inc.'} · Supervisory Area Roll-up</span>
        </footer>
      </div>
    </PrintableDocumentShell>
  );
}
