import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AlertCooldown } from '../alert-cooldown.ts';

describe('AlertCooldown', () => {
  it('sends once per window and reports how many repeats were held back', () => {
    const gate = new AlertCooldown(1000);
    assert.deepEqual(gate.take('k', 0), { send: true, suppressed: 0 });
    assert.equal(gate.take('k', 100).send, false);
    assert.equal(gate.take('k', 200).send, false);
    assert.deepEqual(gate.take('other', 200), { send: true, suppressed: 0 });
    assert.deepEqual(gate.take('k', 1000), { send: true, suppressed: 2 });
  });
});
