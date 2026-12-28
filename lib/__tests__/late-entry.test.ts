import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { eventTimeError, isLoggedLate, lateEntryError } from '../late-entry.ts';

describe('late entry rules', () => {
  it('lets non-admins go back 3 days and admins further, never ahead', () => {
    assert.equal(lateEntryError('2026-12-25', '2026-12-28', 'operator'), null);
    assert.match(lateEntryError('2026-12-24', '2026-12-28', 'manager') ?? '', /Only an admin/);
    assert.equal(lateEntryError('2026-11-01', '2026-12-28', 'admin'), null);
    assert.match(lateEntryError('2026-12-29', '2026-12-28', 'admin') ?? '', /future/);
  });

  it('requires an event time that has already happened', () => {
    const now = Date.parse('2026-12-28T08:00:00+08:00');
    assert.match(eventTimeError('invalid', now) ?? '', /Enter the time/);
    assert.match(eventTimeError(null, now) ?? '', /Enter the time/);
    assert.match(eventTimeError('2026-12-28T22:00:00+08:00', now) ?? '', /future/);
    assert.equal(eventTimeError('2026-12-27T22:00:00+08:00', now), null);
  });

  it('marks real logs entered more than 12 hours after the event', () => {
    const at = { completed_at: '2026-12-27T22:00:00+08:00', created_at: '2026-12-28T11:00:00+08:00' };
    assert.equal(isLoggedLate(at), true);
    assert.equal(isLoggedLate({ ...at, created_at: '2026-12-28T06:00:00+08:00' }), false);
    assert.equal(isLoggedLate({ ...at, is_sample: true }), false);
  });
});
