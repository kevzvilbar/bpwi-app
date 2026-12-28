import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outageTimeRows, type OutageLookup } from '../outage-report.ts';

const down = '2026-12-27T14:20:00Z';
const up = '2026-12-28T04:13:00Z';
const rows = (event: 'shutdown' | 'restoration', at: string, other: OutageLookup) =>
  Object.fromEntries(outageTimeRows(event, at, other, Date.parse(up), (iso) => iso));

test('a confirmed open shutdown is ongoing with downtime so far', () => {
  assert.deepEqual(rows('shutdown', down, { state: 'ongoing' }),
    { 'Shutdown Time': down, Restored: 'Not yet (ongoing)', Downtime: '13 h 53 min as of printing' });
});

test('a restored shutdown and its restoration show the same downtime', () => {
  assert.equal(rows('shutdown', down, { state: 'restored', at: up }).Downtime, '13 h 53 min');
  assert.equal(rows('restoration', up, { state: 'shutdown-found', at: down }).Downtime, '13 h 53 min');
});

test('an unconfirmed state is never reported as ongoing', () => {
  const result = rows('shutdown', down, { state: 'unknown' });
  assert.equal(result.Restored, 'Not available');
  assert.equal(result.Downtime, 'Not available');
});
