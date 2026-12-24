import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeFailedLoads } from '../load-errors.ts';

test('describeFailedLoads is empty when everything loaded', () => {
  assert.equal(describeFailedLoads([['gensets', null], ['profiles', false]]), '');
});

test('describeFailedLoads names only the failed datasets', () => {
  const msg = describeFailedLoads([['facility outage status', { message: 'timeout' }], ['gensets', null]]);
  assert.match(msg, /Could not load: facility outage status\./);
  assert.doesNotMatch(msg, /gensets/);
});
