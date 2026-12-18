import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OUTBOX_LOCK, runLockedItemRetry, watchOutboxLockRelease, withOutboxFlushLock } from '../offline-lock.ts';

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

describe('watchOutboxLockRelease', () => {
  it('notifies once when the in-tab fallback lock is released', async () => {
    let release = () => {};
    const flush = withOutboxFlushLock(OUTBOX_LOCK, () => new Promise<void>((r) => { release = r; }), undefined, null);
    let calls = 0;
    const cancel = watchOutboxLockRelease(() => { calls += 1; }, OUTBOX_LOCK, null);
    assert.equal(typeof cancel, 'function');
    assert.equal(calls, 0);
    release();
    await flush;
    assert.equal(calls, 1);
  });

  it('returns null when no Web Locks API is present and no fallback lock is held', () => {
    const cancel = watchOutboxLockRelease(() => {}, OUTBOX_LOCK, null);
    assert.equal(cancel, null);
  });

  it('waits on Web Locks and supports cancelling before release', async () => {
    const holder: { grantLock: (() => void) | null } = { grantLock: null };
    let aborted = false;
    const fakeLocks = {
      request: <T>(
        _name: string,
        options: { ifAvailable?: boolean; signal?: AbortSignal },
        callback: (lock: unknown) => Promise<T> | T,
      ) =>
        new Promise<T>((resolve, reject) => {
          options.signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('AbortError'));
          });
          holder.grantLock = () => {
            void Promise.resolve(callback({})).then(resolve, reject);
          };
        }),
    };

    let released = 0;
    const cancel = watchOutboxLockRelease(() => { released += 1; }, OUTBOX_LOCK, fakeLocks);
    assert.equal(typeof cancel, 'function');
    cancel?.();
    assert.equal(aborted, true);
    assert.equal(released, 0);

    const cancel2 = watchOutboxLockRelease(() => { released += 1; }, OUTBOX_LOCK, fakeLocks);
    assert.equal(typeof cancel2, 'function');
    holder.grantLock?.();
    await Promise.resolve();
    assert.equal(released, 1);
  });
});
