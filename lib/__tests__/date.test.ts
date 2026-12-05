import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatPrintDate, formatShortDayDate } from '../date.ts';

describe('formatShortDayDate', () => {
  it('formats YYYY-MM-DD strings into short weekday, day, and month labels', () => {
    assert.equal(formatShortDayDate('2026-12-05'), 'Sat, 5 Dec');
    assert.equal(formatShortDayDate('2026-01-03'), 'Sat, 3 Jan');
  });

  it('returns invalid date strings unchanged', () => {
    assert.equal(formatShortDayDate('not-a-date'), 'not-a-date');
    assert.equal(formatShortDayDate('2026-02-31'), '2026-02-31');
    assert.equal(formatShortDayDate(''), '');
  });
});

describe('formatPrintDate', () => {
  it('formats YYYY-MM-DD strings into human-readable dates with year', () => {
    assert.equal(formatPrintDate('2026-12-05'), 'Sat, 5 Dec 2026');
    assert.equal(formatPrintDate('2026-01-03'), 'Sat, 3 Jan 2026');
  });

  it('returns invalid date strings unchanged', () => {
    assert.equal(formatPrintDate('not-a-date'), 'not-a-date');
    assert.equal(formatPrintDate('2026-02-31'), '2026-02-31');
    assert.equal(formatPrintDate(''), '');
  });
});
