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
});
