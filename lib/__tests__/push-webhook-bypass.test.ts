import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldBypassSessionAuth } from '../middleware-rules.ts';

test('the push webhook reaches its route without a session, for POST only', () => {
  assert.equal(shouldBypassSessionAuth('/api/push/notify', 'POST'), true);
  assert.equal(shouldBypassSessionAuth('/api/push/notify', 'GET'), false);
  assert.equal(shouldBypassSessionAuth('/api/push/subscribe', 'POST'), false);
});
