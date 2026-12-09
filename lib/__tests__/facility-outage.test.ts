import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFacilityOutagePayload,
  defaultCauseFor,
  deriveFacilityStatuses,
  describeCause,
  facilitiesNeedingAttention,
  formatElapsed,
  isValidCause,
  validateFacilityOutage,
} from '../facility-outage.ts';

const act = (over: Record<string, unknown>) => ({
  id: String(Math.random()),
  activity_type: 'facility_outage',
  activity_date: '2026-12-09',
  site_or_well: 'Pavia Plant',
  started_at: null,
  completed_at: '2026-12-09T02:00:00Z',
  created_at: '2026-12-09T02:00:00Z',
  details: { outageEvent: 'shutdown', outageCause: 'grid_outage' },
  ...over,
});

describe('facility outage', () => {
  it('offers only causes that fit the event', () => {
    assert.ok(isValidCause('shutdown', 'grid_outage'));
    assert.ok(!isValidCause('shutdown', 'on_genset'));
    assert.ok(isValidCause('restoration', 'back_to_grid'));
    assert.equal(defaultCauseFor('restoration'), 'on_genset');
  });

  it('requires a specification for "others"', () => {
    const base = { outageEvent: 'shutdown' as const, outageCause: 'other', outageCauseOther: '  ' };
    assert.match(validateFacilityOutage(base) ?? '', /specify/i);
    assert.equal(validateFacilityOutage({ ...base, outageCauseOther: 'Sump pump clogged, needs declogging' }), null);
    assert.equal(validateFacilityOutage({ outageEvent: 'shutdown', outageCause: 'grid_outage', outageCauseOther: '' }), null);
  });

  it('stores the specification only for "others"', () => {
    assert.deepEqual(
      buildFacilityOutagePayload({ outageEvent: 'shutdown', outageCause: 'grid_outage', outageCauseOther: 'stale' }),
      { outageEvent: 'shutdown', outageCause: 'grid_outage', outageCauseOther: null },
    );
    assert.equal(describeCause({ outageCause: 'other', outageCauseOther: 'raw pump clogged' }), 'Others: raw pump clogged');
  });

  it('derives the current state from the latest event per site', () => {
    const rows = [
      act({ id: 'a', completed_at: '2026-12-09T02:00:00Z' }),
      act({
        id: 'b',
        completed_at: '2026-12-09T03:00:00Z',
        details: { outageEvent: 'restoration', outageCause: 'on_genset' },
      }),
      act({ id: 'c', site_or_well: 'Well 1', details: { outageEvent: 'shutdown', outageCause: 'other', outageCauseOther: 'raw pump clogged' } }),
      act({ id: 'd', site_or_well: 'Well 2', details: { outageEvent: 'restoration', outageCause: 'back_to_grid' } }),
      act({ id: 'e', site_or_well: 'Well 3', is_sample: true }),
    ];
    const st = deriveFacilityStatuses(rows);
    assert.deepEqual(st.map((s) => [s.site, s.state]), [
      ['Well 1', 'shutdown'],
      ['Pavia Plant', 'on_genset'],
      ['Well 2', 'on_grid'],
    ]);
    assert.deepEqual(facilitiesNeedingAttention(st).map((s) => s.site), ['Well 1', 'Pavia Plant']);
    assert.equal(st[0].cause, 'Others: raw pump clogged');
  });

  it('a later restoration clears an earlier shutdown', () => {
    const st = deriveFacilityStatuses([
      act({ completed_at: '2026-12-09T01:00:00Z' }),
      act({ completed_at: '2026-12-09T05:00:00Z', details: { outageEvent: 'restoration', outageCause: 'back_to_grid' } }),
    ]);
    assert.equal(facilitiesNeedingAttention(st).length, 0);
  });

  it('formats elapsed time', () => {
    const t = Date.parse('2026-12-09T10:00:00Z');
    assert.equal(formatElapsed('2026-12-09T09:30:00Z', t), '30 min');
    assert.equal(formatElapsed('2026-12-09T07:15:00Z', t), '2 h 45 min');
  });

  it('treats spelling, case and spacing variants of a site name as the same facility', () => {
    const statuses = deriveFacilityStatuses([
      act({ site_or_well: 'Pavia Plant', completed_at: '2026-12-09T01:00:00Z', details: { outageEvent: 'shutdown', outageCause: 'grid_outage' } }),
      act({ site_or_well: '  pavia   plant ', completed_at: '2026-12-09T03:00:00Z', details: { outageEvent: 'restoration', outageCause: 'back_to_grid' } }),
    ]);
    // One facility, restored: the older shutdown must not stay flagged under another spelling
    assert.equal(statuses.length, 1);
    assert.equal(statuses[0].state, 'on_grid');
    assert.equal(statuses[0].site, 'pavia plant'); // spelling of the latest event, whitespace tidied
    assert.equal(facilitiesNeedingAttention(statuses).length, 0);
  });

  it('keeps different facilities separate even when their names are similar', () => {
    const statuses = deriveFacilityStatuses([
      act({ site_or_well: 'BAR Well 1' }),
      act({ site_or_well: 'BAR Well 10' }),
    ]);
    assert.deepEqual(statuses.map((x) => x.site).sort(), ['BAR Well 1', 'BAR Well 10']);
  });

  it('orders events by the real instant, not by the text of the timestamp', () => {
    // 08:00 Manila (+08:00) is 00:00 UTC, i.e. EARLIER than 01:00 UTC even though "08" > "01" as text
    const statuses = deriveFacilityStatuses([
      act({ completed_at: '2026-12-09T01:00:00+00:00', details: { outageEvent: 'restoration', outageCause: 'back_to_grid' } }),
      act({ completed_at: '2026-12-09T08:00:00+08:00', details: { outageEvent: 'shutdown', outageCause: 'grid_outage' } }),
    ]);
    assert.equal(statuses[0].state, 'on_grid');
    // fractional seconds and a trailing Z compare correctly too
    const later = deriveFacilityStatuses([
      act({ completed_at: '2026-12-09T01:00:00Z', details: { outageEvent: 'shutdown', outageCause: 'grid_outage' } }),
      act({ completed_at: '2026-12-09T01:00:00.500Z', details: { outageEvent: 'restoration', outageCause: 'on_genset' } }),
    ]);
    assert.equal(later[0].state, 'on_genset');
  });

  it('ignores events with an unparseable time instead of letting them win', () => {
    const statuses = deriveFacilityStatuses([
      act({ completed_at: '2026-12-09T01:00:00Z', details: { outageEvent: 'shutdown', outageCause: 'grid_outage' } }),
      act({ completed_at: 'not a time', created_at: 'not a time', details: { outageEvent: 'restoration', outageCause: 'back_to_grid' } }),
    ]);
    assert.equal(statuses[0].state, 'shutdown');
  });
});
