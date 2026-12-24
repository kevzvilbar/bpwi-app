import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { deliverNotification, MAX_CONSECUTIVE_FAILURES } from '../push/deliver.ts';

type Sub = { id: string; endpoint: string; p256dh: string; auth: string; failure_count: number };

function fakeDb(subs: Sub[]) {
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const deletes: string[] = [];
  const db = {
    from: (table: string) => {
      assert.equal(table, 'push_subscriptions');
      return {
        select: () => ({ eq: async () => ({ data: subs, error: null }) }),
        update: (patch: Record<string, unknown>) => ({ eq: async (_c: string, id: string) => { updates.push({ id, patch }); return { error: null }; } }),
        delete: () => ({ eq: async (_c: string, id: string) => { deletes.push(id); return { error: null }; } }),
      };
    },
  } as unknown as SupabaseClient;
  return { db, updates, deletes };
}

const rec = { id: 'n1', user_id: 'u1', kind: 'k', title: 'Hello', body: 'World', href: '/pm' };
const sub = (id: string, failure_count = 0): Sub => ({ id, endpoint: `https://push/${id}`, p256dh: 'p', auth: 'a', failure_count });
const NOW = new Date('2026-01-01T00:00:00Z');

describe('deliverNotification', () => {
  it('sends the payload to every device and records success', async () => {
    const { db, updates } = fakeDb([sub('a'), sub('b', 3)]);
    const sent: string[] = [];
    const res = await deliverNotification(db, rec, async (s, json) => { sent.push(`${s.id}:${JSON.parse(json).url}`); }, () => NOW);
    assert.deepEqual(res, { sent: 2, removed: 0, failed: 0 });
    assert.deepEqual(sent.sort(), ['a:/pm', 'b:/pm']);
    assert.ok(updates.every((u) => u.patch.failure_count === 0));
  });

  it('removes expired devices (410) and keeps delivering to the others', async () => {
    const { db, deletes } = fakeDb([sub('gone'), sub('ok')]);
    const res = await deliverNotification(db, rec, async (s) => {
      if (s.id === 'gone') throw Object.assign(new Error('gone'), { statusCode: 410 });
    }, () => NOW);
    assert.deepEqual(res, { sent: 1, removed: 1, failed: 0 });
    assert.deepEqual(deletes, ['gone']);
  });

  it('counts transient failures, then drops the device after repeated failures', async () => {
    const { db, updates, deletes } = fakeDb([sub('flaky', 1), sub('dead', MAX_CONSECUTIVE_FAILURES - 1)]);
    const res = await deliverNotification(db, rec, async () => { throw Object.assign(new Error('boom'), { statusCode: 500 }); }, () => NOW);
    assert.deepEqual(res, { sent: 0, removed: 1, failed: 1 });
    assert.deepEqual(deletes, ['dead']);
    assert.deepEqual(updates, [{ id: 'flaky', patch: { last_failure_at: NOW.toISOString(), failure_count: 2 } }]);
  });

  it('does nothing when the user has no devices', async () => {
    const { db } = fakeDb([]);
    let called = false;
    const res = await deliverNotification(db, rec, async () => { called = true; });
    assert.deepEqual(res, { sent: 0, removed: 0, failed: 0 });
    assert.equal(called, false);
  });
});
