import { outageIntervals } from './outage-intervals.ts';
/**
 * Weekly / monthly / custom Area Report: pure roll-up of existing log data for one or more areas.
 *
 * Zero `@/` imports so Node's native test runner executes this module directly.
 */

import { pressureReading, type Reading } from './pressure.ts';
import { SERVICE_AREAS } from './site-topology.ts';
import type { SiteCatalogEntry } from './site-topology.ts';
import {
  AREA_BY_ID,
  REPORT_AREAS,
  change,
  inPeriod,
  manilaDate,
  normName,
  previousPeriod,
  resolveRecordArea,
  resolveRecordAreas,
  type MetricChange,
  type ReportAreaId,
  type ReportAreaKey,
  type ReportAreaKind,
  type ReportPeriod,
} from './area-report-core.ts';
import {
  emptyWaterLoss,
  emptyWaterQuality,
  extractAreaWaterLoss,
  extractAreaWaterQuality,
  type AreaWaterLossSummary,
  type AreaWaterQualitySummary,
  type PaviaAreaOpsReport,
  type WakeboardAreaOpsReport,
} from './area-report-ops.ts';
import { FACILITY_OUTAGE_ACTIVITY_TYPE, describeCause } from './facility-outage.ts';
import { roundM3 } from './water-loss-tabulation.ts';

export * from './area-report-core.ts';
export * from './area-report-ops.ts';

export interface AreaReportActivity {
  id: string;
  activity_date: string;
  activity_type: string;
  status: 'draft' | 'submitted' | 'verified' | 'flagged' | string;
  site_or_well: string | null;
  created_at?: string;
  started_at?: string | null;
  completed_at?: string | null;
  is_sample?: boolean | null;
  details?: Record<string, unknown> | null;
}

export interface AreaReportJobOrder {
  id: string;
  site_or_well: string | null;
  account_number: string | null;
  status: 'pending' | 'in_progress' | 'submitted' | 'completed' | 'cancelled' | string;
  deadline: string | null;
  created_at: string;
  completed_at: string | null;
  is_sample?: boolean | null;
}

export interface AreaReportPmTask {
  id: string;
  locations: readonly string[];
  scheduled_date: string;
  status: 'planned' | 'done' | 'postponed' | string;
}

export interface AreaReportIncident {
  id: string;
  status: 'draft' | 'submitted' | 'returned' | 'noted' | string;
  site_or_well: string | null;
  location: string | null;
  incident_date: string;
}

export type WellInterval = { site: string; reading_date: string; prior_date: string | null; volume_m3: number | null };
export interface AreaReportData {
  wells?: readonly WellInterval[];
  activities: readonly AreaReportActivity[];
  jobOrders: readonly AreaReportJobOrder[];
  pmTasks: readonly AreaReportPmTask[];
  incidents: readonly AreaReportIncident[];
}

export interface BuildAreaReportOptions {
  areas: readonly ReportAreaId[];
  period: ReportPeriod;
  data: AreaReportData;
  catalog?: readonly SiteCatalogEntry[];
  /** "Today" (Manila). Open job orders are only judged overdue up to this date. */
  asOf?: string;
  paviaOps?: PaviaAreaOpsReport | null;
  wakeboardOps?: WakeboardAreaOpsReport | null;
}

export interface OutageEvent {
  date: string;
  /** When it happened (ISO); empty when the log carries no timestamp. */
  at: string;
  site: string;
  event: 'shutdown' | 'restoration';
  cause: string;
}

/** Oldest first. Site and event type only break ties, so a restoration can never print ahead of an earlier shutdown. */
function byWhenItHappened(x: OutageEvent, y: OutageEvent): number {
  return x.date.localeCompare(y.date)
    || (Date.parse(x.at) || 0) - (Date.parse(y.at) || 0)
    || x.site.localeCompare(y.site)
    || (x.event === y.event ? 0 : x.event === 'shutdown' ? -1 : 1);
}

export interface AreaMetrics {
  wells: WellInterval[];
  pressure: Reading[];
  activities: { total: number; flagged: number; byType: Record<string, number> };
  jobOrders: { opened: number; completed: number; openAtEnd: number; overdue: number };
  pm: { scheduled: number; done: number; postponed: number; planned: number; completionPct: number | null };
  incidents: { total: number; noted: number; pendingNote: number; returned: number };
  outages: { ongoingMs: number; restoredMs: number; ongoingCount: number; shutdowns: number; restorations: number; byCause: Record<string, number>; events: OutageEvent[]; stillDown: { site: string; at: number }[] };
  connections: {
    disconnections: number;
    reconnections: number;
    bySubUnit: Record<string, { disconnections: number; reconnections: number }>;
  };
  waterQuality: AreaWaterQualitySummary;
  waterLoss: AreaWaterLossSummary;
}

export interface AreaReportSection {
  area: ReportAreaKey | 'COMBINED';
  label: string;
  kind: ReportAreaKind | 'unassigned' | 'combined';
  current: AreaMetrics;
  previous: AreaMetrics;
  changes: AreaMetricChanges;
}

export interface AreaMetricChanges {
  activitiesTotal: MetricChange;
  jobOrdersOpened: MetricChange;
  jobOrdersCompleted: MetricChange;
  jobOrdersOverdue: MetricChange;
  pmDone: MetricChange;
  incidents: MetricChange;
  shutdowns: MetricChange;
  disconnections: MetricChange;
  reconnections: MetricChange;
}

export interface AreaReport {
  period: ReportPeriod;
  previousPeriod: ReportPeriod;
  areas: ReportAreaId[];
  sections: AreaReportSection[];
  combined: AreaReportSection | null;
  unassigned: AreaReportSection;
  paviaOps: PaviaAreaOpsReport | null;
  wakeboardOps: WakeboardAreaOpsReport | null;
}

const OPEN_JO = new Set(['pending', 'in_progress', 'submitted']);

export function emptyMetrics(): AreaMetrics {
  return {
    wells: [],
    pressure: [],
    activities: { total: 0, flagged: 0, byType: {} },
    jobOrders: { opened: 0, completed: 0, openAtEnd: 0, overdue: 0 },
    pm: { scheduled: 0, done: 0, postponed: 0, planned: 0, completionPct: null },
    incidents: { total: 0, noted: 0, pendingNote: 0, returned: 0 },
    outages: { ongoingMs: 0, restoredMs: 0, ongoingCount: 0, shutdowns: 0, restorations: 0, byCause: {}, events: [], stillDown: [] },
    connections: { disconnections: 0, reconnections: 0, bySubUnit: {} },
    waterQuality: emptyWaterQuality(),
    waterLoss: emptyWaterLoss(),
  };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function subUnitFor(act: AreaReportActivity, area: ReportAreaKey): string {
  if (area === 'UNASSIGNED' || area === 'PAVIA' || area === 'WAKEBOARD') return 'Not specified';
  const units = SERVICE_AREAS[area].subUnits;
  const site = normName(act.site_or_well);
  const fromSite = units.find((u) => normName(u) === site);
  if (fromSite) return fromSite;
  const d = act.details ?? {};
  for (const key of ['subUnit', 'phase', 'village', 'zone']) {
    const raw = normName(str(d[key]));
    const hit = raw && units.find((u) => normName(u) === raw || normName(u).endsWith(` ${raw}`));
    if (hit) return hit;
  }
  return 'Not specified';
}

function finishPm(m: AreaMetrics): void {
  const { scheduled, done } = m.pm;
  m.pm.completionPct = scheduled > 0 ? Math.round((done / scheduled) * 100) : null;
}

function applyPmStatus(pm: AreaMetrics['pm'], status: string): void {
  pm.scheduled += 1;
  if (status === 'done') pm.done += 1;
  else if (status === 'postponed') pm.postponed += 1;
  else pm.planned += 1;
}

function computePeriod(
  period: ReportPeriod,
  data: AreaReportData,
  catalog: readonly SiteCatalogEntry[] | undefined,
  asOf: string | undefined,
): Map<ReportAreaKey, AreaMetrics> {
  const byArea = new Map<ReportAreaKey, AreaMetrics>();
  const actsByArea = new Map<ReportAreaKey, AreaReportActivity[]>();
  const get = (k: ReportAreaKey): AreaMetrics => {
    let m = byArea.get(k);
    if (!m) {
      m = emptyMetrics();
      byArea.set(k, m);
    }
    return m;
  };
  for (const row of data.wells ?? []) {
    if (!inPeriod(row.reading_date, period)) continue;
    const within = row.prior_date && Date.parse(row.prior_date) >= Date.parse(period.start)-86400000;
    get(resolveRecordArea({sites:[row.site]},catalog)).wells.push(within ? row : {...row,volume_m3:null});
  }
  const judgeAt = asOf && asOf < period.end ? asOf : period.end;

  for (const interval of outageIntervals(data.activities, period.start, judgeAt, Date.now())) {
    const outages = get(resolveRecordArea({ sites: [interval.site] }, catalog)).outages;
    if (interval.ongoing) {
      outages.ongoingMs += interval.ms;
      outages.ongoingCount++;
      outages.stillDown.push({ site: interval.site, at: interval.at });
    } else outages.restoredMs += interval.ms;
  }

  for (const a of data.activities) {
    if (a.is_sample || a.status === 'draft') continue;
    if (!inPeriod(a.activity_date, period)) continue;
    const account = str(a.details?.accountNumber) || str(a.details?.accountNo) || null;
    const reading = pressureReading(a);
    const area = reading?.area ?? resolveRecordArea({ sites: [a.site_or_well], account }, catalog);
    const list = actsByArea.get(area) ?? [];
    list.push(a);
    actsByArea.set(area, list);

    const m = get(area);
    if (reading) m.pressure.push(reading);
    m.activities.total += 1;
    if (a.status === 'flagged') m.activities.flagged += 1;
    m.activities.byType[a.activity_type] = (m.activities.byType[a.activity_type] ?? 0) + 1;

    if (a.activity_type === FACILITY_OUTAGE_ACTIVITY_TYPE) {
      const d = a.details ?? {};
      const event = d.outageEvent === 'restoration' ? 'restoration' : d.outageEvent === 'shutdown' ? 'shutdown' : null;
      if (event) {
        const cause = describeCause(d) || 'Not stated';
        if (event === 'shutdown') m.outages.shutdowns += 1;
        else m.outages.restorations += 1;
        m.outages.byCause[cause] = (m.outages.byCause[cause] ?? 0) + 1;
        m.outages.events.push({ date: a.activity_date.slice(0, 10), at: a.completed_at || a.started_at || a.created_at || '', site: a.site_or_well ?? '', event, cause });
      }
    } else if (a.activity_type === 'disconnection' || a.activity_type === 'reconnection') {
      const unit = subUnitFor(a, area);
      const row = (m.connections.bySubUnit[unit] ??= { disconnections: 0, reconnections: 0 });
      if (a.activity_type === 'disconnection') {
        m.connections.disconnections += 1;
        row.disconnections += 1;
      } else {
        m.connections.reconnections += 1;
        row.reconnections += 1;
      }
    }
  }

  for (const j of data.jobOrders) {
    if (j.is_sample) continue;
    const area = resolveRecordArea({ sites: [j.site_or_well], account: j.account_number }, catalog);
    const created = manilaDate(j.created_at);
    const completed = j.status === 'completed' ? manilaDate(j.completed_at) : null;
    const m = get(area);
    if (inPeriod(created, period)) m.jobOrders.opened += 1;
    if (completed && inPeriod(completed, period)) m.jobOrders.completed += 1;
    if (j.status === 'cancelled') continue;
    const createdByEnd = created !== null && created <= period.end;
    const stillOpen = OPEN_JO.has(j.status) || (completed !== null && completed > period.end);
    if (createdByEnd && stillOpen) {
      m.jobOrders.openAtEnd += 1;
      const due = manilaDate(j.deadline);
      if (due && due < judgeAt) m.jobOrders.overdue += 1;
    }
  }

  for (const t of data.pmTasks) {
    if (!inPeriod(t.scheduled_date, period)) continue;
    for (const area of resolveRecordAreas({ sites: t.locations }, catalog)) {
      applyPmStatus(get(area).pm, t.status);
    }
  }

  for (const i of data.incidents) {
    if (i.status === 'draft') continue;
    if (!inPeriod(i.incident_date, period)) continue;
    const area = resolveRecordArea({ sites: [i.site_or_well, i.location] }, catalog);
    const m = get(area);
    m.incidents.total += 1;
    if (i.status === 'noted') m.incidents.noted += 1;
    else if (i.status === 'returned') m.incidents.returned += 1;
    else m.incidents.pendingNote += 1;
  }

  for (const [area, m] of byArea.entries()) {
    finishPm(m);
    const areaActs = actsByArea.get(area) ?? [];
    m.waterQuality = extractAreaWaterQuality(areaActs);
    m.waterLoss = extractAreaWaterLoss(areaActs);
    m.outages.events.sort(byWhenItHappened);
  }
  return byArea;
}

function deduplicatedPmForAreas(
  period: ReportPeriod,
  pmTasks: readonly AreaReportPmTask[],
  selectedSet: ReadonlySet<ReportAreaKey>,
  catalog: readonly SiteCatalogEntry[] | undefined,
): AreaMetrics['pm'] {
  const pm: AreaMetrics['pm'] = { scheduled: 0, done: 0, postponed: 0, planned: 0, completionPct: null };
  for (const t of pmTasks) {
    if (!inPeriod(t.scheduled_date, period)) continue;
    if (resolveRecordAreas({ sites: t.locations }, catalog).some((a) => selectedSet.has(a))) {
      applyPmStatus(pm, t.status);
    }
  }
  pm.completionPct = pm.scheduled > 0 ? Math.round((pm.done / pm.scheduled) * 100) : null;
  return pm;
}

function combinedWaterQualityForAreas(
  period: ReportPeriod,
  activities: readonly AreaReportActivity[],
  selectedSet: ReadonlySet<ReportAreaKey>,
  catalog: readonly SiteCatalogEntry[] | undefined,
): AreaWaterQualitySummary {
  const matched = activities.filter((a) => {
    if (a.is_sample || a.status === 'draft' || !inPeriod(a.activity_date, period)) return false;
    const account = str(a.details?.accountNumber) || str(a.details?.accountNo) || null;
    return selectedSet.has(resolveRecordArea({ sites: [a.site_or_well], account }, catalog));
  });
  return extractAreaWaterQuality(matched);
}

/** Adds metric sets together (used for the combined report). */
export function sumMetrics(list: readonly AreaMetrics[]): AreaMetrics {
  const out = emptyMetrics();
  for (const m of list) {
    out.wells.push(...m.wells);
    out.pressure.push(...m.pressure);
    out.activities.total += m.activities.total;
    out.activities.flagged += m.activities.flagged;
    for (const [k, v] of Object.entries(m.activities.byType)) {
      out.activities.byType[k] = (out.activities.byType[k] ?? 0) + v;
    }
    out.jobOrders.opened += m.jobOrders.opened;
    out.jobOrders.completed += m.jobOrders.completed;
    out.jobOrders.openAtEnd += m.jobOrders.openAtEnd;
    out.jobOrders.overdue += m.jobOrders.overdue;
    out.pm.scheduled += m.pm.scheduled;
    out.pm.done += m.pm.done;
    out.pm.postponed += m.pm.postponed;
    out.pm.planned += m.pm.planned;
    out.incidents.total += m.incidents.total;
    out.incidents.noted += m.incidents.noted;
    out.incidents.pendingNote += m.incidents.pendingNote;
    out.incidents.returned += m.incidents.returned;
    out.outages.ongoingMs += m.outages.ongoingMs;
    out.outages.restoredMs += m.outages.restoredMs;
    out.outages.ongoingCount += m.outages.ongoingCount;
    out.outages.shutdowns += m.outages.shutdowns;
    out.outages.restorations += m.outages.restorations;
    for (const [k, v] of Object.entries(m.outages.byCause)) {
      out.outages.byCause[k] = (out.outages.byCause[k] ?? 0) + v;
    }
    out.outages.events.push(...m.outages.events);
    out.outages.stillDown.push(...m.outages.stillDown);
    out.connections.disconnections += m.connections.disconnections;
    out.connections.reconnections += m.connections.reconnections;
    for (const [k, v] of Object.entries(m.connections.bySubUnit)) {
      const row = (out.connections.bySubUnit[k] ??= { disconnections: 0, reconnections: 0 });
      row.disconnections += v.disconnections;
      row.reconnections += v.reconnections;
    }
    out.waterLoss.backwashM3 = roundM3(out.waterLoss.backwashM3 + m.waterLoss.backwashM3);
    out.waterLoss.backwashRuns += m.waterLoss.backwashRuns;
    out.waterLoss.flushingM3 = roundM3(out.waterLoss.flushingM3 + m.waterLoss.flushingM3);
    out.waterLoss.flushingRuns += m.waterLoss.flushingRuns;
    out.waterLoss.totalM3 = roundM3(out.waterLoss.totalM3 + m.waterLoss.totalM3);
  }
  finishPm(out);
  out.outages.events.sort(byWhenItHappened);
  return out;
}

function changesFor(cur: AreaMetrics, prev: AreaMetrics): AreaMetricChanges {
  return {
    activitiesTotal: change(cur.activities.total, prev.activities.total),
    jobOrdersOpened: change(cur.jobOrders.opened, prev.jobOrders.opened),
    jobOrdersCompleted: change(cur.jobOrders.completed, prev.jobOrders.completed),
    jobOrdersOverdue: change(cur.jobOrders.overdue, prev.jobOrders.overdue),
    pmDone: change(cur.pm.done, prev.pm.done),
    incidents: change(cur.incidents.total, prev.incidents.total),
    shutdowns: change(cur.outages.shutdowns, prev.outages.shutdowns),
    disconnections: change(cur.connections.disconnections, prev.connections.disconnections),
    reconnections: change(cur.connections.reconnections, prev.connections.reconnections),
  };
}

function section(
  area: AreaReportSection['area'],
  kind: AreaReportSection['kind'],
  label: string,
  cur: AreaMetrics,
  prev: AreaMetrics,
): AreaReportSection {
  return { area, label, kind, current: cur, previous: prev, changes: changesFor(cur, prev) };
}

/**
 * Builds the report for the chosen areas and period, with the previous period alongside.
 * One area gives one section; several give one section each plus a combined total.
 */
export function buildAreaReport(opts: BuildAreaReportOptions): AreaReport {
  const areas = REPORT_AREAS.map((a) => a.id).filter((id) => opts.areas.includes(id));
  const prevPeriod = previousPeriod(opts.period);
  const cur = computePeriod(opts.period, opts.data, opts.catalog, opts.asOf);
  const prev = computePeriod(prevPeriod, opts.data, opts.catalog, opts.asOf);

  const sections = areas.map((id) => {
    const def = AREA_BY_ID.get(id)!;
    return section(id, def.kind, def.label, cur.get(id) ?? emptyMetrics(), prev.get(id) ?? emptyMetrics());
  });

  let combined: AreaReportSection | null = null;
  if (sections.length > 1) {
    const selectedSet = new Set<ReportAreaKey>(areas);
    const curSum = sumMetrics(sections.map((s) => s.current));
    const prevSum = sumMetrics(sections.map((s) => s.previous));
    curSum.pm = deduplicatedPmForAreas(opts.period, opts.data.pmTasks, selectedSet, opts.catalog);
    prevSum.pm = deduplicatedPmForAreas(prevPeriod, opts.data.pmTasks, selectedSet, opts.catalog);
    curSum.waterQuality = combinedWaterQualityForAreas(opts.period, opts.data.activities, selectedSet, opts.catalog);
    prevSum.waterQuality = combinedWaterQualityForAreas(prevPeriod, opts.data.activities, selectedSet, opts.catalog);
    combined = section('COMBINED', 'combined', sections.map((s) => s.label).join(' + '), curSum, prevSum);
  }

  return {
    period: opts.period,
    previousPeriod: prevPeriod,
    areas,
    sections,
    combined,
    unassigned: section(
      'UNASSIGNED',
      'unassigned',
      'Unassigned',
      cur.get('UNASSIGNED') ?? emptyMetrics(),
      prev.get('UNASSIGNED') ?? emptyMetrics(),
    ),
    paviaOps: opts.paviaOps ?? null,
    wakeboardOps: opts.wakeboardOps ?? null,
  };
}
