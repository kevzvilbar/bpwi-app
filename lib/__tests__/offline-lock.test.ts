import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OUTBOX_LOCK, runLockedItemRetry, withOutboxFlushLock } from '../offline-lock.ts';

describe('runLockedItemRetry', () => {
  it('does not run while another flush holds the outbox lock', async () => {
    let release = () => {};
    const flush = withOutboxFlushLock(OUTBOX_LOCK, () => new Promise<void>((r) => { release = r; }), undefined, null);
    let ran = false;
    const out = await runLockedItemRetry(async () => 'item', async () => { ran = true; return 'ran'; }, { busy: 'busy', gone: 'gone' }, null);
    assert.equal(out, 'busy');
    assert.equal(ran, false);
    release();
    await flush;
  });

  it('does not resend an item another tab already synced', async () => {
    let ran = false;
    const out = await runLockedItemRetry(async () => null, async () => { ran = true; return 'ran'; }, { busy: 'busy', gone: 'gone' }, null);
    assert.equal(out, 'gone');
    assert.equal(ran, false);
  });

  it('runs with the freshly read item', async () => {
    const out = await runLockedItemRetry(async () => 'latest', async (v) => v, { busy: 'busy', gone: 'gone' }, null);
    assert.equal(out, 'latest');
  });
});
