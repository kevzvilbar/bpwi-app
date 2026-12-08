import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSiteStatus } from '../site-status.ts';

const zero = { discrepancy: 0, out: 0, low: 0, overduePm: 0, openPm: 0 };

describe('summarizeSiteStatus', () => {
  it('returns nothing to flag for a healthy site', () => {
    assert.deepEqual(summarizeSiteStatus(zero), { worst: null, details: [] });
  });

  it('shows only the worst status as the pill and moves the rest into details', () => {
    const s = summarizeSiteStatus({ ...zero, out: 1, low: 2, openPm: 2 });
    assert.deepEqual(s.worst, { label: '1 out', tone: 'danger' });
    assert.deepEqual(s.details, ['2 low stock', '2 PM open']);
  });

  it('ranks out of stock above discrepancy above PM overdue above low stock above PM open', () => {
    const all = summarizeSiteStatus({ discrepancy: 1, out: 1, low: 1, overduePm: 1, openPm: 1 });
    assert.equal(all.worst?.label, '1 out');
    assert.deepEqual(all.details, ['1 discrepancy', '1 PM overdue', '1 low stock']);
    assert.equal(summarizeSiteStatus({ ...zero, discrepancy: 1, overduePm: 1, low: 1 }).worst?.label, '1 discrepancy');
    assert.equal(summarizeSiteStatus({ ...zero, overduePm: 1, low: 1 }).worst?.label, '1 PM overdue');
    assert.equal(summarizeSiteStatus({ ...zero, low: 1, openPm: 3 }).worst?.label, '1 low stock');
  });

  it('uses the info tone only for a lone open PM and warn for low stock', () => {
    assert.deepEqual(summarizeSiteStatus({ ...zero, openPm: 2 }).worst, { label: '2 PM open', tone: 'info' });
    assert.equal(summarizeSiteStatus({ ...zero, low: 2 }).worst?.tone, 'warn');
  });

  it('does not list open PMs separately when PMs are overdue', () => {
    const s = summarizeSiteStatus({ ...zero, overduePm: 2, openPm: 5 });
    assert.deepEqual(s, { worst: { label: '2 PM overdue', tone: 'danger' }, details: [] });
  });
});
