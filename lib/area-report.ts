/**
 * Weekly / monthly Area Report: pure roll-up of existing log data for one or more areas.
 *
 * Areas
 * - Plants: Pavia Plant, Wakeboard Plant.
 * - Service areas: BAR, PRR, PR2, DHP, LEG.
 *
 * Which area a record belongs to is decided in this order (first match wins):
 *   1. The site / well name on the record ("BAR Well 2", "Pavia Plant Clarifier"), using the saved
 *      site list when it has the name, then the naming rules.
 *   2. The customer account prefix (BAR, PRR, PR2, DHP, LEG) for account-based records.
 *   3. Otherwise the record is counted under "Unassigned" so nothing is silently left out.
 * The `area_code_id` on a log is a duty station (Plant / Field Operations), not a place, so it is
 * deliberately not used.
 *
 * Intentionally uses zero `@/` imports so Node's native test runner executes it directly.
 */

import { SERVICE_AREAS } from './site-topology.ts';
import type { SiteCatalogEntry } from './site-topology.ts';
import { AREA_BY_ID, REPORT_AREAS, inPeriod, manilaDate, normName, previousPeriod, resolveRecordArea } from './area-report-core.ts';
import type { ReportAreaId, ReportAreaKey, ReportAreaKind, ReportPeriod } from './area-report-core.ts';
import { FACILITY_OUTAGE_ACTIVITY_TYPE, describeCause } from './facility-outage.ts';

export * from './area-report-core.ts';

// ---------------------------------------------------------------------------
// Inputs (structural, so the module does not depend on app types)
// ---------------------------------------------------------------------------

export interface AreaReportActivity {
  id: string;
  activity_date: string;
  activity_type: string;
  status: 'draft' | 'submitted' | 'verified' | 'flagged' | string;
  site_or_well: string | null;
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

export interface AreaReportData {
  activities: readonly AreaReportActivity[];
  jobOrders: readonly AreaReportJobOrder[];
  pmTasks: readonly AreaReportPmTask[];
  incidents: readonly AreaReportIncident[];
}

export interface BuildAreaReportOptions {
  areas: readonly ReportAreaId[];
  period: ReportPeriod;
  data: AreaReportData;
  /** Saved site list, so a log's site name can be matched to its area. */
  catalog?: readonly SiteCatalogEntry[];
  /** "Today" (Manila). Open job orders are only judged overdue up to this date. */
  asOf?: string;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface OutageEvent {
  date: string;
  site: string;
  event: 'shutdown' | 'restoration';
  cause: string;
}

export interface AreaMetrics {
  activities: {
    total: number;
    flagged: number;
    byType: Record<string, number>;
  };
  jobOrders: {
    opened: number;
    completed: number;
    /** Still open at the end of the period (or today, if earlier). */
    openAtEnd: number;
    overdue: number;
  };
  pm: {
    scheduled: number;
    done: number;
    postponed: number;
    planned: number;
    /** done / scheduled as a whole percent, null when nothing was scheduled. */
    completionPct: number | null;
  };
  incidents: {
    total: number;
    noted: number;
    pendingNote: number;
    returned: number;
  };
  outages: {
    shutdowns: number;
    restorations: number;
    byCause: Record<string, number>;
    events: OutageEvent[];
  };
  /** Customer service connections (service areas only have account-based logs). */
  connections: {
    disconnections: number;
    reconnections: number;
    /** Per village / phase / site, e.g. "BAR Phase 2"; "Not specified" when the log has none. */
    bySubUnit: Record<string, { disconnections: number; reconnections: number }>;
  };
}

export interface MetricChange {
  current: number;
  previous: number;
  delta: number;
  /** Whole percent vs previous, null when previous was 0. */
  pct: number | null;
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
  /** Sum of all selected areas, present when more than one area is ticked. */
  combined: AreaReportSection | null;
  /** Records in the period that matched no area (never silently dropped). */
  unassigned: AreaReportSection;
}

// ---------------------------------------------------------------------------
// Calculation
// ---------------------------------------------------------------------------

const OPEN_JO = new Set(['pending', 'in_progress', 'submitted']);

export function emptyMetrics(): AreaMetrics {
  return {
    activities: { total: 0, flagged: 0, byType: {} },
    jobOrders: { opened: 0, completed: 0, openAtEnd: 0, overdue: 0 },
    pm: { scheduled: 0, done: 0, postponed: 0, planned: 0, completionPct: null },
    incidents: { total: 0, noted: 0, pendingNote: 0, returned: 0 },
    outages: { shutdowns: 0, restorations: 0, byCause: {}, events: [] },
    connections: { disconnections: 0, reconnections: 0, bySubUnit: {} },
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

/** All areas' metrics for one period, keyed by area (including UNASSIGNED). */
function computePeriod(
  period: ReportPeriod,
  data: AreaReportData,
  catalog: readonly SiteCatalogEntry[] | undefined,
  asOf: string | undefined,
): Map<ReportAreaKey, AreaMetrics> {
  const byArea = new Map<ReportAreaKey, AreaMetrics>();
  const get = (k: ReportAreaKey): AreaMetrics => {
    let m = byArea.get(k);
    if (!m) {
      m = emptyMetrics();
      byArea.set(k, m);
    }
    return m;
  };
  const judgeAt = asOf && asOf < period.end ? asOf : period.end;

  for (const a of data.activities) {
    if (a.is_sample || a.status === 'draft') continue;
    if (!inPeriod(a.activity_date, period)) continue;
    const account = str(a.details?.accountNumber) || str(a.details?.accountNo) || null;
    const area = resolveRecordArea({ sites: [a.site_or_well], account }, catalog);
    const m = get(area);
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
        m.outages.events.push({ date: a.activity_date.slice(0, 10), site: a.site_or_well ?? '', event, cause });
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
    const area = resolveRecordArea({ sites: t.locations }, catalog);
    const m = get(area);
    m.pm.scheduled += 1;
    if (t.status === 'done') m.pm.done += 1;
    else if (t.status === 'postponed') m.pm.postponed += 1;
    else m.pm.planned += 1;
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

  for (const m of byArea.values()) {
    finishPm(m);
    m.outages.events.sort((x, y) => x.date.localeCompare(y.date) || x.site.localeCompare(y.site));
  }
  return byArea;
}

/** Adds metric sets together (used for the combined report). */
export function sumMetrics(list: readonly AreaMetrics[]): AreaMetrics {
  const out = emptyMetrics();
  for (const m of list) {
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
    out.outages.shutdowns += m.outages.shutdowns;
    out.outages.restorations += m.outages.restorations;
    for (const [k, v] of Object.entries(m.outages.byCause)) {
      out.outages.byCause[k] = (out.outages.byCause[k] ?? 0) + v;
    }
    out.outages.events.push(...m.outages.events);
    out.connections.disconnections += m.connections.disconnections;
    out.connections.reconnections += m.connections.reconnections;
    for (const [k, v] of Object.entries(m.connections.bySubUnit)) {
      const row = (out.connections.bySubUnit[k] ??= { disconnections: 0, reconnections: 0 });
      row.disconnections += v.disconnections;
      row.reconnections += v.reconnections;
    }
  }
  finishPm(out);
  out.outages.events.sort((x, y) => x.date.localeCompare(y.date) || x.site.localeCompare(y.site));
  return out;
}

export function change(current: number, previous: number): MetricChange {
  return {
    current,
    previous,
    delta: current - previous,
    pct: previous === 0 ? null : Math.round(((current - previous) / previous) * 100),
  };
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

  const combined =
    sections.length > 1
      ? section(
          'COMBINED',
          'combined',
          sections.map((s) => s.label).join(' + '),
          sumMetrics(sections.map((s) => s.current)),
          sumMetrics(sections.map((s) => s.previous)),
        )
      : null;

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
  };
}
