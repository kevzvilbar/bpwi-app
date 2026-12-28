import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELD_FOR_ADMIN, syncQueuedActivity } from '../offline-sync-core.ts';

const lateError = { message: 'Activity date (2026-12-20) must be within the last 3 days and not in the future' };
const payload = { id: 'a1', organization_id: 'o1', logged_by: 'u1', activity_date: '2026-12-20', activity_type: 'other' };

function client(holdError: { code?: string; message: string } | null) {
  const held: unknown[] = [];
  const sb = {
    from: (table: string) => ({
      insert: (row: unknown) => {
        if (table === 'late_log_requests') { held.push(row); return Promise.resolve({ error: holdError }); }
        return { select: () => ({ single: async () => ({ data: null, error: lateError }) }) };
      },
    }),
  };
  return { sb: sb as never, held };
}

const sync = (sb: never) => syncQueuedActivity(sb, 'q1', payload, async () => ({ url: '', storagePath: null }) as never);

test('a log past the late limit is handed to an admin', async () => {
  const { sb, held } = client(null);
  const row = await sync(sb);
  assert.equal(row[HELD_FOR_ADMIN], true);
  assert.equal(held.length, 1);
});

test('a resend of an already held log also clears the queue', async () => {
  assert.equal((await sync(client({ code: '23505', message: 'duplicate' }).sb))[HELD_FOR_ADMIN], true);
});

test('the log stays queued when it cannot be handed over', async () => {
  await assert.rejects(sync(client({ message: 'relation does not exist' }).sb), /within the last 3 days/);
});
