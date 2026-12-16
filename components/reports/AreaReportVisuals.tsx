import type {
  AreaReport,
  AreaReportSection,
  PaviaAreaOpsReport,
  WakeboardAreaOpsReport,
} from '@/lib/area-report';
import { ACTIVITY_TYPE_MAP } from '@/lib/activity-types';
import { clampPct, sharePct, turbidityScaleMax } from '@/lib/area-report-visuals';
import {
  DailyVolumeBarChart,
  DonutChart,
  LimitTrack,
  PairedBars,
  RankBars,
  RingGauge,
  StackedBar,
  VizCard,
  fmtNum,
  type PairedRow,
} from '@/components/reports/AreaReportCharts';

interface Cols {
  cur: string;
  prev: string;
}

const PNSDW_TURBIDITY_NTU = 5;

/* ───────────────────────── Hero band (presentation headline) ───────────────────────── */

export function HeroBand({ report }: { report: AreaReport }) {
  const sec = report.combined ?? report.sections[0];
  if (!sec) return null;
  const cur = sec.current;
  const pavia = report.paviaOps?.current;
  const tiles = [
    { label: 'Field activities', value: fmtNum(cur.activities.total), sub: `${fmtNum(cur.activities.flagged)} flagged` },
    { label: 'Job orders completed', value: fmtNum(cur.jobOrders.completed), sub: `${fmtNum(cur.jobOrders.openAtEnd)} still open` },
    {
      label: 'PM completion',
      value: cur.pm.completionPct !== null ? `${cur.pm.completionPct}%` : '—',
      sub: `${cur.pm.done} of ${cur.pm.scheduled} tasks`,
    },
    { label: 'Incident reports', value: fmtNum(cur.incidents.total), sub: `${cur.incidents.pendingNote} pending note` },
  ];
  if (pavia && pavia.daysWithReadings > 0) {
    if (pavia.distributedM3 > 0) {
      tiles.push({ label: 'Pavia delivered', value: `${fmtNum(pavia.distributedM3, 0)} m³`, sub: `${pavia.daysWithReadings} reading days` });
    } else if (pavia.producedM3 > 0) {
      tiles.push({ label: 'Pavia produced', value: `${fmtNum(pavia.producedM3, 0)} m³`, sub: `${pavia.daysWithReadings} days · delivered N/A` });
    }
    if (pavia.costs && pavia.costs.totalPhp > 0) {
      const costLabel = pavia.costs.totalPhp >= 10000 ? `₱${fmtNum(pavia.costs.totalPhp / 1000, 1)}k` : `₱${fmtNum(pavia.costs.totalPhp, 0)}`;
      const perM3 = pavia.costs.costPerM3Php !== null ? `₱${fmtNum(pavia.costs.costPerM3Php, 2)} / m³` : 'production cost';
      tiles.push({ label: 'Production cost', value: costLabel, sub: perM3 });
    }
  }
  return (
    <div className="ar-hero" aria-label="Headline numbers">
      <div className="ar-hero-kicker">At a glance · {sec.label}</div>
      <div className="ar-hero-tiles">
        {tiles.map((t) => (
          <div key={t.label} className="ar-hero-tile">
            <strong>{t.value}</strong>
            <span>{t.label}</span>
            <em>{t.sub}</em>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────── Area comparison (multi-area reports) ───────────────────────── */

export function AreaComparison({ sections }: { sections: readonly AreaReportSection[] }) {
  if (sections.length < 2) return null;
  const metric = (title: string, pick: (s: AreaReportSection) => number) => (
    <VizCard title={title}>
      <RankBars
        label={title}
        rows={sections.map((s, i) => ({ label: s.label, value: pick(s), tone: i }))}
      />
    </VizCard>
  );
  return (
    <div className="ar-viz-block">
      <h3 className="ar-block-title">Area comparison</h3>
      <div className="ar-viz-row is-three">
        {metric('Field activities', (s) => s.current.activities.total)}
        {metric('Job orders completed', (s) => s.current.jobOrders.completed)}
        {metric('PM tasks done', (s) => s.current.pm.done)}
      </div>
    </div>
  );
}

/* ───────────────────────── Per-section visuals ───────────────────────── */

export function SectionVisuals({ sec, cols }: { sec: AreaReportSection; cols: Cols }) {
  const { current: cur, previous: prev } = sec;
  const actSlices = Object.entries(cur.activities.byType).map(([type, value]) => ({
    key: type,
    label: ACTIVITY_TYPE_MAP[type] ?? type.replace(/_/g, ' '),
    value,
  }));
  const wl = cur.waterLoss;
  const wq = cur.waterQuality;
  const compare: PairedRow[] = [
    { label: 'Activity logs', cur: cur.activities.total, prev: prev.activities.total },
    { label: 'Job orders completed', cur: cur.jobOrders.completed, prev: prev.jobOrders.completed },
    { label: 'PM tasks done', cur: cur.pm.done, prev: prev.pm.done },
    { label: 'Incident reports', cur: cur.incidents.total, prev: prev.incidents.total, lowerIsBetter: true },
    { label: 'Shutdowns', cur: cur.outages.shutdowns, prev: prev.outages.shutdowns, lowerIsBetter: true },
  ];

  return (
    <div className="ar-viz-block">
      <h3 className="ar-block-title">Visual summary</h3>
      <div className="ar-viz-row">
        <VizCard title="Preventive maintenance" note={`${cur.pm.done} of ${cur.pm.scheduled} done`} accent="teal">
          <RingGauge
            pct={cur.pm.completionPct}
            centerValue={cur.pm.completionPct !== null ? `${cur.pm.completionPct}%` : '—'}
            centerLabel="completed"
            label={`PM completion ${cur.pm.completionPct ?? 'not available'} percent`}
          />
          <StackedBar
            title="PM status"
            emptyText="No PM tasks scheduled."
            parts={[
              { label: 'Done', value: cur.pm.done, tone: 0 },
              { label: 'Planned', value: cur.pm.planned, tone: 1 },
              { label: 'Postponed', value: cur.pm.postponed, tone: 2 },
            ]}
          />
        </VizCard>

        <VizCard title="Activity mix" note={`${fmtNum(cur.activities.total)} logs`} accent="navy">
          <DonutChart
            slices={actSlices}
            centerValue={fmtNum(cur.activities.total)}
            centerLabel="activities"
            label="Share of field activities by type"
            emptyText="No non-draft field activities in this period."
          />
        </VizCard>
      </div>

      <VizCard title={`${cols.cur} vs ${cols.prev.toLowerCase()}`} wide accent="navy">
        <PairedBars rows={compare} curLabel={cols.cur} prevLabel={cols.prev} />
      </VizCard>

      <div className="ar-viz-row">
        <VizCard title="Workload status" accent="teal">
          <StackedBar
            title="Job orders"
            emptyText="No job orders in this period."
            parts={[
              { label: 'Completed', value: cur.jobOrders.completed, tone: 0 },
              { label: 'Open', value: Math.max(0, cur.jobOrders.openAtEnd - cur.jobOrders.overdue), tone: 1 },
              { label: 'Overdue', value: cur.jobOrders.overdue, tone: 3 },
            ]}
          />
          <StackedBar
            title="Incident reports"
            emptyText="No incident reports in this period."
            parts={[
              { label: 'Noted', value: cur.incidents.noted, tone: 0 },
              { label: 'Pending note', value: cur.incidents.pendingNote, tone: 1 },
              { label: 'Returned', value: cur.incidents.returned, tone: 2 },
            ]}
          />
        </VizCard>

        <VizCard title="Water quality vs PNSDW" accent="teal">
          <LimitTrack
            title="Treated / site turbidity"
            avg={wq.prodTurbAvg}
            peak={wq.prodTurbMax}
            limit={PNSDW_TURBIDITY_NTU}
            scaleMax={turbidityScaleMax(wq.prodTurbMax, wq.prodTurbAvg)}
            unit="NTU"
          />
          <LimitTrack
            title="Raw water turbidity"
            avg={wq.rawTurbAvg}
            peak={wq.rawTurbMax}
            limit={PNSDW_TURBIDITY_NTU}
            scaleMax={turbidityScaleMax(wq.rawTurbMax, wq.rawTurbAvg)}
            unit="NTU"
          />
        </VizCard>
      </div>

      <VizCard title="Operational water loss" note={`${fmtNum(wl.totalM3, 1)} m³`} wide accent="amber">
        <DonutChart
          slices={[
            { key: 'backwash', label: 'Filter backwash', value: wl.backwashM3 },
            { key: 'flushing', label: 'Line flushing', value: wl.flushingM3 },
          ]}
          centerValue={fmtNum(wl.totalM3, 0)}
          centerLabel="m³ lost"
          label="Operational water loss split between backwash and flushing"
          emptyText="No backwash or flushing volume logged."
          unit="m³"
          decimals={1}
        />
      </VizCard>
    </div>
  );
}

/* ───────────────────────── Pavia Plant visuals ───────────────────────── */

export function PaviaVisuals({ ops, cols }: { ops: PaviaAreaOpsReport; cols: Cols }) {
  const c = ops.current;
  const p = ops.previous;
  const dv = ops.dailyVolumeSummary;
  const recovery = sharePct(c.producedM3, c.intakeM3);
  const distribution = c.distributedM3 > 0 ? sharePct(c.distributedM3, c.producedM3) : null;
  const backwashShare = sharePct(c.backwashM3, c.producedM3);
  const specificEnergy = c.producedM3 > 0 && c.powerKwh > 0 ? Math.round((c.powerKwh / c.producedM3) * 100) / 100 : null;

  const dailyTitle =
    dv.mode === 'production'
      ? 'Daily water production'
      : dv.mode === 'mixed'
        ? 'Daily water delivered & production'
        : 'Daily water delivered';
  const dailyAccent = dv.mode === 'production' || dv.mode === 'mixed' ? 'amber' : 'teal';

  const balance: PairedRow[] = [
    { label: 'Raw water intake', cur: c.intakeM3, prev: p.intakeM3, unit: 'm³', decimals: 0 },
    { label: 'Water produced', cur: c.producedM3, prev: p.producedM3, unit: 'm³', decimals: 0 },
    { label: 'Distributed', cur: c.distributedM3, prev: p.distributedM3, unit: 'm³', decimals: 0 },
    { label: 'Backwash water', cur: c.backwashM3, prev: p.backwashM3, unit: 'm³', decimals: 0, lowerIsBetter: true },
  ];
  const chems: PairedRow[] = [
    { label: 'PAC', cur: c.pacKg, prev: p.pacKg, unit: 'kg', decimals: 1, neutral: true },
    { label: 'Polymer', cur: c.polymerKg, prev: p.polymerKg, unit: 'kg', decimals: 2, neutral: true },
    { label: 'Chlorine, granular', cur: c.chlorineGranularKg, prev: p.chlorineGranularKg, unit: 'kg', decimals: 1, neutral: true },
    { label: 'Power used', cur: c.powerKwh, prev: p.powerKwh, unit: 'kWh', decimals: 0, neutral: true },
  ];
  const costs = c.costs;

  return (
    <div className="ar-viz-block">
      <h3 className="ar-block-title">Pavia Plant at a glance</h3>

      <VizCard
        title={dailyTitle}
        note={dv.daysWithData > 0 ? `${dv.daysWithData} day${dv.daysWithData === 1 ? '' : 's'} with volume data` : undefined}
        wide
        accent={dailyAccent}
      >
        <DailyVolumeBarChart series={ops.dailySeries} summary={dv} />
      </VizCard>

      <VizCard title="Water balance" wide note={`${c.daysWithReadings} reading day${c.daysWithReadings === 1 ? '' : 's'}`} accent="teal">
        <PairedBars rows={balance} curLabel={cols.cur} prevLabel={cols.prev} />
      </VizCard>

      <div className="ar-viz-row">
        <VizCard title="Plant efficiency" accent="navy">
          <div className="ar-ring-pair">
            <div>
              {recovery !== null ? (
                <>
                  <RingGauge
                    pct={recovery}
                    centerValue={`${recovery}%`}
                    centerLabel="recovery"
                    label={`Plant recovery ${recovery} percent of raw intake`}
                  />
                  <span className="ar-ring-sub">Produced ÷ intake</span>
                </>
              ) : backwashShare !== null ? (
                <>
                  <RingGauge
                    pct={backwashShare}
                    centerValue={`${backwashShare}%`}
                    centerLabel="backwash"
                    label={`Backwash water ${backwashShare} percent of water produced`}
                  />
                  <span className="ar-ring-sub">Backwash ÷ produced · intake N/A</span>
                </>
              ) : (
                <>
                  <RingGauge pct={null} centerValue="—" centerLabel="recovery" label="Plant recovery not available" />
                  <span className="ar-ring-sub">Produced ÷ intake</span>
                </>
              )}
            </div>
            <div>
              {distribution !== null ? (
                <>
                  <RingGauge
                    pct={distribution}
                    centerValue={`${distribution}%`}
                    centerLabel="distributed"
                    label={`Distributed ${distribution} percent of produced water`}
                  />
                  <span className="ar-ring-sub">Distributed ÷ produced</span>
                </>
              ) : specificEnergy !== null ? (
                <>
                  <RingGauge
                    pct={clampPct((specificEnergy / 1.0) * 100)}
                    centerValue={fmtNum(specificEnergy, 2)}
                    centerLabel="kWh / m³"
                    label={`Specific energy ${specificEnergy} kilowatt-hours per cubic meter produced`}
                  />
                  <span className="ar-ring-sub">Power ÷ produced · dist. N/A</span>
                </>
              ) : (
                <>
                  <RingGauge pct={null} centerValue="—" centerLabel="distributed" label="Distributed share not available" />
                  <span className="ar-ring-sub">Distributed ÷ produced</span>
                </>
              )}
            </div>
          </div>
        </VizCard>

        {costs ? (
          <VizCard title="Production cost" note={costs.costPerM3Php !== null ? `₱${fmtNum(costs.costPerM3Php, 2)} / m³` : undefined} accent="navy">
            <DonutChart
              slices={[
                { key: 'chem', label: 'Chemicals', value: costs.chemicalPhp },
                { key: 'bag', label: 'Bag filters', value: costs.bagFilterPhp },
                { key: 'power', label: 'Grid power', value: costs.powerPhp },
                { key: 'diesel', label: 'Genset diesel', value: costs.dieselPhp },
              ]}
              centerValue={costs.totalPhp >= 10000 ? `₱${fmtNum(costs.totalPhp / 1000, 1)}k` : `₱${fmtNum(costs.totalPhp, 0)}`}
              centerLabel="total"
              label="Production cost split by chemicals, bag filters, grid power and genset diesel"
              emptyText="No production costs recorded."
              prefix="₱"
              decimals={0}
            />
          </VizCard>
        ) : (
          <VizCard title="Production cost" accent="navy">
            <p className="ar-viz-empty">Costs are hidden for this report.</p>
          </VizCard>
        )}
      </div>

      <VizCard title="Chemicals and energy" wide accent="teal">
        <PairedBars rows={chems} curLabel={cols.cur} prevLabel={cols.prev} />
      </VizCard>
    </div>
  );
}

/* ───────────────────────── Wakeboard Plant visuals ───────────────────────── */

export function WakeboardVisuals({ ops, cols }: { ops: WakeboardAreaOpsReport; cols: Cols }) {
  const c = ops.current;
  const p = ops.previous;
  const rows: PairedRow[] = [
    { label: 'Backwash water', cur: c.backwashM3, prev: p.backwashM3, unit: 'm³', decimals: 1, lowerIsBetter: true },
    { label: 'Chlorine, granular', cur: c.chlorineGranularKg, prev: p.chlorineGranularKg, unit: 'kg', decimals: 1, neutral: true },
    { label: 'Chlorine, liquid', cur: c.chlorineLiquidL, prev: p.chlorineLiquidL, unit: 'L', decimals: 1, neutral: true },
    { label: 'Genset diesel', cur: c.gensetDieselL, prev: p.gensetDieselL, unit: 'L', decimals: 1, neutral: true },
  ];
  return (
    <div className="ar-viz-block">
      <h3 className="ar-block-title">Wakeboard Plant at a glance</h3>
      <VizCard title="Consumption vs previous period" wide accent="teal">
        <PairedBars rows={rows} curLabel={cols.cur} prevLabel={cols.prev} />
      </VizCard>
    </div>
  );
}
