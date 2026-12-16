import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAreaReport,
  change,
  manilaDate,
  nextPeriod,
  periodDays,
  previousPeriod,
  resolveAreaFromAccount,
  resolveAreaFromSite,
  resolvePeriod,
  resolveRecordArea,
  sumMetrics,
} from '../area-report.ts';
import type { AreaReportData } from '../area-report.ts';

describe('periods', () => {
  it('a week runs Monday to Sunday, from any day inside it', () => {
    // 2026-12-16 is a Wednesday.
    for (const day of ['2026-12-14', '2026-12-16', '2026-12-20']) {
      const p = resolvePeriod('week', day);
      assert.equal(p.start, '2026-12-14');
      assert.equal(p.end, '2026-12-20');
    }
    assert.equal(periodDays(resolvePeriod('week', '2026-12-16')), 7);
  });

  it('a Sunday belongs to the week that ends on it, not the next one', () => {
    assert.equal(resolvePeriod('week', '2026-12-20').start, '2026-12-14');
    assert.equal(resolvePeriod('week', '2026-12-21').start, '2026-12-21');
  });

  it('weeks cross month and year boundaries', () => {
    const p = resolvePeriod('week', '2027-01-01'); // Friday
    assert.equal(p.start, '2026-12-28');
    assert.equal(p.end, '2027-01-03');
    assert.equal(p.label, 'Dec 28, 2026 – Jan 3, 2027');
  });

  it('a month runs from the 1st to its last day, including leap February', () => {
    assert.deepEqual(
      [resolvePeriod('month', '2026-12-16').start, resolvePeriod('month', '2026-12-16').end],
      ['2026-12-01', '2026-12-31'],
    );
    assert.equal(resolvePeriod('month', '2028-02-10').end, '2028-02-29');
    assert.equal(resolvePeriod('month', '2026-02-10').end, '2026-02-28');
    assert.equal(resolvePeriod('month', '2026-12-16').label, 'Dec 2026');
  });

  it('previous and next step by whole weeks and months', () => {
    const w = resolvePeriod('week', '2026-12-16');
    assert.equal(previousPeriod(w).start, '2026-12-07');
    assert.equal(previousPeriod(w).end, '2026-12-13');
    assert.equal(nextPeriod(w).start, '2026-12-21');
    const m = resolvePeriod('month', '2027-01-15');
    assert.equal(previousPeriod(m).start, '2026-12-01');
    assert.equal(previousPeriod(m).end, '2026-12-31');
    assert.equal(nextPeriod(m).start, '2027-02-01');
  });

  it('turns timestamps into Manila dates', () => {
    assert.equal(manilaDate('2026-12-14T17:30:00Z'), '2026-12-15'); // 01:30 Manila next day
    assert.equal(manilaDate('2026-12-14T15:59:00Z'), '2026-12-14');
    assert.equal(manilaDate('2026-12-14'), '2026-12-14');
    assert.equal(manilaDate(null), null);
  });
});

describe('which area a record belongs to', () => {
  it('uses the site name', () => {
    assert.equal(resolveAreaFromSite('BAR Well 2'), 'BAR');
    assert.equal(resolveAreaFromSite('PRR Well 1'), 'PRR');
    assert.equal(resolveAreaFromSite('PR2 Well 5'), 'PR2');
    assert.equal(resolveAreaFromSite('DHP Entrance'), 'DHP');
    assert.equal(resolveAreaFromSite('LEG Well 1'), 'LEG');
    assert.equal(resolveAreaFromSite('Pavia Plant'), 'PAVIA');
    assert.equal(resolveAreaFromSite('Pavia Plant Clarifier'), 'PAVIA');
    assert.equal(resolveAreaFromSite('Wakeboard Plant'), 'WAKEBOARD');
    assert.equal(resolveAreaFromSite('Wakeboard Well 1'), 'WAKEBOARD');
  });

  it('does not mistake PR2 / PRR / BAR inside other words', () => {
    assert.equal(resolveAreaFromSite('Barangay Hall'), null);
    assert.equal(resolveAreaFromSite('Main Office'), null);
    assert.equal(resolveAreaFromSite(''), null);
    assert.equal(resolveAreaFromSite(null), null);
  });

  it('prefers the saved site list over the name', () => {
    const catalog = [{ name: 'Old Pumphouse', area_code: 'DHP' }];
    assert.equal(resolveAreaFromSite('Old Pumphouse', catalog), 'DHP');
    assert.equal(resolveAreaFromSite('Old Pumphouse'), null);
  });

  it('uses the account prefix for customer records', () => {
    assert.equal(resolveAreaFromAccount('BAR-001-002-003'), 'BAR');
    assert.equal(resolveAreaFromAccount('dhp001001001001'), 'DHP');
    assert.equal(resolveAreaFromAccount('XYZ123'), null);
    assert.equal(resolveAreaFromAccount(''), null);
  });

  it('site first, then account, else Unassigned', () => {
    assert.equal(resolveRecordArea({ sites: ['PRR Well 1'], account: 'BAR001' }), 'PRR');
    assert.equal(resolveRecordArea({ sites: ['Main Office'], account: 'BAR001' }), 'BAR');
    assert.equal(resolveRecordArea({ sites: [null], account: null }), 'UNASSIGNED');
  });
});

const PERIOD = resolvePeriod('week', '2026-12-16'); // Dec 14 – 20

function data(): AreaReportData {
  return {
    activities: [
      { id: 'a1', activity_date: '2026-12-15', activity_type: 'tank_cleaning', status: 'verified', site_or_well: 'BAR Well 2' },
      { id: 'a2', activity_date: '2026-12-16', activity_type: 'flushing', status: 'submitted', site_or_well: 'BAR Phase 2' },
      { id: 'a3', activity_date: '2026-12-16', activity_type: 'flushing', status: 'flagged', site_or_well: 'PRR Well 1' },
      { id: 'a4', activity_date: '2026-12-16', activity_type: 'backwash', status: 'draft', site_or_well: 'Pavia Plant' },
      { id: 'a5', activity_date: '2026-12-16', activity_type: 'backwash', status: 'submitted', site_or_well: 'Pavia Plant', is_sample: true },
      { id: 'a6', activity_date: '2026-12-17', activity_type: 'backwash', status: 'submitted', site_or_well: 'Pavia Plant' },
      { id: 'a7', activity_date: '2026-12-10', activity_type: 'backwash', status: 'submitted', site_or_well: 'Pavia Plant' },
      { id: 'a8', activity_date: '2026-12-18', activity_type: 'disconnection', status: 'submitted', site_or_well: 'BAR Phase 2', details: { accountNumber: 'BAR001002003004' } },
      { id: 'a9', activity_date: '2026-12-18', activity_type: 'reconnection', status: 'submitted', site_or_well: null, details: { accountNumber: 'BAR001002003005' } },
      { id: 'a10', activity_date: '2026-12-19', activity_type: 'disconnection', status: 'submitted', site_or_well: null, details: { accountNumber: 'BAR001' } },
      { id: 'a11', activity_date: '2026-12-17', activity_type: 'facility_outage', status: 'verified', site_or_well: 'PR2 Well 5', details: { outageEvent: 'shutdown', outageCause: 'grid_outage' } },
      { id: 'a12', activity_date: '2026-12-17', activity_type: 'facility_outage', status: 'verified', site_or_well: 'PR2 Well 5', details: { outageEvent: 'restoration', outageCause: 'on_genset' } },
      { id: 'a13', activity_date: '2026-12-18', activity_type: 'general_task', status: 'submitted', site_or_well: 'Main Office' },
    ],
    jobOrders: [
      { id: 'j1', site_or_well: 'BAR Well 2', account_number: null, status: 'completed', deadline: '2026-12-16', created_at: '2026-12-14T02:00:00Z', completed_at: '2026-12-16T02:00:00Z' },
      { id: 'j2', site_or_well: null, account_number: 'BAR001', status: 'pending', deadline: '2026-12-15', created_at: '2026-12-15T02:00:00Z', completed_at: null },
      { id: 'j3', site_or_well: 'PRR Well 1', account_number: null, status: 'in_progress', deadline: '2026-12-30', created_at: '2026-12-09T02:00:00Z', completed_at: null },
      { id: 'j4', site_or_well: 'PRR Well 1', account_number: null, status: 'cancelled', deadline: '2026-12-01', created_at: '2026-12-02T02:00:00Z', completed_at: null },
      // opened last week, completed this week
      { id: 'j5', site_or_well: 'BAR Well 2', account_number: null, status: 'completed', deadline: '2026-12-12', created_at: '2026-12-08T02:00:00Z', completed_at: '2026-12-17T02:00:00Z' },
      // completed AFTER the period: still open at the end of it
      { id: 'j6', site_or_well: 'BAR Well 2', account_number: null, status: 'completed', deadline: '2026-12-18', created_at: '2026-12-15T02:00:00Z', completed_at: '2026-12-22T02:00:00Z' },
    ],
    pmTasks: [
      { id: 'p1', locations: ['BAR Well 1'], scheduled_date: '2026-12-15', status: 'done' },
      { id: 'p2', locations: ['BAR Well 3'], scheduled_date: '2026-12-16', status: 'planned' },
      { id: 'p3', locations: ['BAR Well 4'], scheduled_date: '2026-12-17', status: 'postponed' },
      { id: 'p4', locations: ['Pavia Plant Clarifier'], scheduled_date: '2026-12-18', status: 'done' },
      { id: 'p5', locations: [], scheduled_date: '2026-12-18', status: 'done' },
      { id: 'p6', locations: ['BAR Well 1'], scheduled_date: '2026-12-08', status: 'done' },
    ],
    incidents: [
      { id: 'i1', status: 'noted', site_or_well: 'BAR Well 2', location: '', incident_date: '2026-12-15' },
      { id: 'i2', status: 'submitted', site_or_well: null, location: 'PRR Well 1', incident_date: '2026-12-16' },
      { id: 'i3', status: 'draft', site_or_well: 'BAR Well 2', location: '', incident_date: '2026-12-16' },
      { id: 'i4', status: 'returned', site_or_well: 'Pavia Plant', location: '', incident_date: '2026-12-18' },
    ],
  };
}

describe('buildAreaReport', () => {
  const report = buildAreaReport({
    areas: ['BAR'],
    period: PERIOD,
    data: data(),
    asOf: '2026-12-20',
  });
  const bar = report.sections[0];

  it('keeps one section per chosen area, in the standard order', () => {
    assert.equal(report.sections.length, 1);
    assert.equal(bar.area, 'BAR');
    assert.equal(report.combined, null);
    const two = buildAreaReport({ areas: ['LEG', 'PAVIA', 'BAR'], period: PERIOD, data: data() });
    assert.deepEqual(two.areas, ['PAVIA', 'BAR', 'LEG']);
  });

  it('counts activities by type, skipping drafts, samples and other weeks', () => {
    assert.equal(bar.current.activities.byType.tank_cleaning, 1);
    assert.equal(bar.current.activities.byType.flushing, 1);
    const pavia = buildAreaReport({ areas: ['PAVIA'], period: PERIOD, data: data() }).sections[0];
    assert.equal(pavia.current.activities.total, 1); // a6 only
    assert.equal(pavia.current.activities.byType.backwash, 1);
    assert.equal(pavia.previous.activities.total, 1); // a7 last week
  });

  it('counts flagged logs separately but still in the total', () => {
    const prr = buildAreaReport({ areas: ['PRR'], period: PERIOD, data: data() }).sections[0];
    assert.equal(prr.current.activities.total, 1);
    assert.equal(prr.current.activities.flagged, 1);
  });

  it('assigns account-only logs by prefix and counts them as connections', () => {
    assert.equal(bar.current.connections.disconnections, 2);
    assert.equal(bar.current.connections.reconnections, 1);
    assert.deepEqual(bar.current.connections.bySubUnit['BAR Phase 2'], { disconnections: 1, reconnections: 0 });
    assert.deepEqual(bar.current.connections.bySubUnit['Not specified'], { disconnections: 1, reconnections: 1 });
  });

  it('lists shutdowns and restorations with their causes', () => {
    const pr2 = buildAreaReport({ areas: ['PR2'], period: PERIOD, data: data() }).sections[0];
    assert.equal(pr2.current.outages.shutdowns, 1);
    assert.equal(pr2.current.outages.restorations, 1);
    assert.deepEqual(pr2.current.outages.byCause, { 'Grid power outage': 1, 'Online under genset': 1 });
    assert.deepEqual(
      pr2.current.outages.events.map((e) => [e.date, e.site, e.event]),
      [
        ['2026-12-17', 'PR2 Well 5', 'shutdown'],
        ['2026-12-17', 'PR2 Well 5', 'restoration'],
      ],
    );
  });

  it('job orders: opened, completed, still open and overdue', () => {
    // BAR: j1 opened+completed, j2 opened (open, overdue), j5 completed (opened last week),
    // j6 opened this week and only completed after the period, so open at the end.
    assert.equal(bar.current.jobOrders.opened, 3);
    assert.equal(bar.current.jobOrders.completed, 2);
    assert.equal(bar.current.jobOrders.openAtEnd, 2); // j2, j6
    assert.equal(bar.current.jobOrders.overdue, 2); // j2 (Dec 15) and j6 (Dec 18) both past due by Dec 20
  });

  it('does not count cancelled job orders as open', () => {
    const prr = buildAreaReport({ areas: ['PRR'], period: PERIOD, data: data() }).sections[0];
    assert.equal(prr.current.jobOrders.openAtEnd, 1); // j3 only
    assert.equal(prr.current.jobOrders.overdue, 0);
  });

  it('only judges overdue up to today for a period still running', () => {
    const early = buildAreaReport({ areas: ['BAR'], period: PERIOD, data: data(), asOf: '2026-12-16' }).sections[0];
    assert.equal(early.current.jobOrders.overdue, 1); // j2 only; j6 is not due yet
  });

  it('PM: done against scheduled, with postponed and still planned', () => {
    assert.deepEqual(
      { ...bar.current.pm },
      { scheduled: 3, done: 1, postponed: 1, planned: 1, completionPct: 33 },
    );
    const pavia = buildAreaReport({ areas: ['PAVIA'], period: PERIOD, data: data() }).sections[0];
    assert.equal(pavia.current.pm.completionPct, 100);
    const leg = buildAreaReport({ areas: ['LEG'], period: PERIOD, data: data() }).sections[0];
    assert.equal(leg.current.pm.completionPct, null);
  });

  it('incidents: drafts are left out; status split is shown', () => {
    assert.deepEqual(
      { ...bar.current.incidents },
      { total: 1, noted: 1, pendingNote: 0, returned: 0 },
    );
    const prr = buildAreaReport({ areas: ['PRR'], period: PERIOD, data: data() }).sections[0];
    assert.equal(prr.current.incidents.pendingNote, 1); // found through the location text
    const pavia = buildAreaReport({ areas: ['PAVIA'], period: PERIOD, data: data() }).sections[0];
    assert.equal(pavia.current.incidents.returned, 1);
  });

  it('shows change against the previous week', () => {
    assert.deepEqual(bar.changes.pmDone, { current: 1, previous: 1, delta: 0, pct: 0 });
    const pavia = buildAreaReport({ areas: ['PAVIA'], period: PERIOD, data: data() }).sections[0];
    assert.deepEqual(pavia.changes.activitiesTotal, { current: 1, previous: 1, delta: 0, pct: 0 });
    assert.deepEqual(change(6, 3), { current: 6, previous: 3, delta: 3, pct: 100 });
    assert.deepEqual(change(2, 4), { current: 2, previous: 4, delta: -2, pct: -50 });
    assert.deepEqual(change(5, 0), { current: 5, previous: 0, delta: 5, pct: null });
    assert.deepEqual(change(0, 0), { current: 0, previous: 0, delta: 0, pct: null });
  });

  it('reports records that match no area under Unassigned, not nowhere', () => {
    assert.equal(report.unassigned.current.activities.total, 1); // a13 Main Office
    assert.equal(report.unassigned.current.pm.scheduled, 1); // p5 with no location
    assert.equal(report.unassigned.current.activities.byType.general_task, 1);
  });

  it('every record lands in exactly one place', () => {
    const all = buildAreaReport({
      areas: ['PAVIA', 'WAKEBOARD', 'BAR', 'PRR', 'PR2', 'DHP', 'LEG'],
      period: PERIOD,
      data: data(),
    });
    const sections = [...all.sections, all.unassigned];
    const acts = sections.reduce((n, s) => n + s.current.activities.total, 0);
    // a1,a2,a3,a6,a8,a9,a10,a11,a12,a13 in the week (drafts, samples, other weeks excluded)
    assert.equal(acts, 10);
    assert.equal(sections.reduce((n, s) => n + s.current.pm.scheduled, 0), 5);
    assert.equal(sections.reduce((n, s) => n + s.current.incidents.total, 0), 3);
  });

  it('combines several areas into one total', () => {
    const two = buildAreaReport({ areas: ['BAR', 'PRR'], period: PERIOD, data: data() });
    assert.ok(two.combined);
    assert.equal(two.combined.label, 'BAR + PRR');
    assert.equal(
      two.combined.current.activities.total,
      two.sections[0].current.activities.total + two.sections[1].current.activities.total,
    );
    assert.equal(
      two.combined.current.jobOrders.opened,
      two.sections[0].current.jobOrders.opened + two.sections[1].current.jobOrders.opened,
    );
    // completion % comes from the summed counts, not an average of the two percentages
    assert.equal(two.combined.current.pm.scheduled, 3);
    assert.equal(two.combined.current.pm.completionPct, 33);
    assert.equal(two.combined.current.incidents.total, 2);
  });

  it('works for a month and compares with the previous month', () => {
    const month = buildAreaReport({ areas: ['PAVIA'], period: resolvePeriod('month', '2026-12-16'), data: data() });
    assert.equal(month.period.label, 'Dec 2026');
    assert.equal(month.previousPeriod.label, 'Nov 2026');
    assert.equal(month.sections[0].current.activities.total, 2); // a6 + a7
  });

  it('is empty, not an error, when there is no data', () => {
    const empty = buildAreaReport({
      areas: ['LEG'],
      period: PERIOD,
      data: { activities: [], jobOrders: [], pmTasks: [], incidents: [] },
    });
    assert.equal(empty.sections[0].current.activities.total, 0);
    assert.equal(empty.sections[0].current.pm.completionPct, null);
    assert.equal(empty.sections[0].changes.incidents.pct, null);
  });

  it('sums nothing to an empty set', () => {
    assert.equal(sumMetrics([]).activities.total, 0);
  });
});
