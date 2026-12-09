import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  updateActivitiesVerification,
  updateActivityVerification,
  type VerificationPatch,
} from '../activity-verification-api.ts';

type Resp = { data: unknown; error: { message: string; code?: string } | null };

/** Minimal chainable stand-in for supabase-js: records each update body/filter and replays queued responses. */
function fakeSb(responses: Resp[]) {
  const calls: Array<{ table: string; body: Record<string, unknown>; filter: string; values: unknown }> = [];
  const sb = {
    from(table: string) {
      return {
        update(body: Record<string, unknown>) {
          const call = { table, body, filter: '', values: undefined as unknown };
          calls.push(call);
          const resp = () => responses.shift() ?? { data: null, error: { message: 'no queued response' } };
          const chain = {
            eq(_c: string, v: unknown) { call.filter = 'eq'; call.values = v; return chain; },
            in(_c: string, v: unknown) { call.filter = 'in'; call.values = v; return chain; },
            select(_cols: string) { return chain; },
            single() { return Promise.resolve(resp()); },
            then(res: (r: Resp) => unknown, rej?: (e: unknown) => unknown) { return Promise.resolve(resp()).then(res, rej); },
          };
          return chain;
        },
      };
    },
  };
  return { sb: sb as never, calls };
}

const patch: VerificationPatch = { status: 'verified', verified_by: 'u1', verified_at: '2026-12-08T00:00:00Z', review_note: null };
const sigErr = { message: 'column "verified_signature_data" of relation "daily_activities" does not exist', code: '42703' };

describe('updateActivityVerification', () => {
  it('stamps the signature on the returned row', async () => {
    const { sb, calls } = fakeSb([{ data: { id: 'a1', status: 'verified' }, error: null }]);
    const out = await updateActivityVerification(sb, 'a1', patch, 'data:image/png;base64,AAA');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.verified_signature_data, 'data:image/png;base64,AAA');
    assert.equal(calls[0].filter, 'eq');
    assert.equal(out.error, null);
    assert.equal((out.data as { verified_signature_data: string }).verified_signature_data, 'data:image/png;base64,AAA');
  });

  it('retries without the signature column when the schema predates it', async () => {
    const { sb, calls } = fakeSb([
      { data: null, error: sigErr },
      { data: { id: 'a1', status: 'verified' }, error: null },
    ]);
    const out = await updateActivityVerification(sb, 'a1', patch, 'sig');
    assert.equal(calls.length, 2);
    assert.ok('verified_signature_data' in calls[0].body);
    assert.ok(!('verified_signature_data' in calls[1].body));
    assert.equal(out.error, null);
    assert.equal((out.data as { id: string }).id, 'a1');
  });

  it('does not retry for unrelated errors and surfaces them', async () => {
    const { sb, calls } = fakeSb([{ data: null, error: { message: 'new row violates row-level security policy', code: '42501' } }]);
    const out = await updateActivityVerification(sb, 'a1', patch, null);
    assert.equal(calls.length, 1);
    assert.equal(out.data, null);
    assert.match(out.error?.message ?? '', /row-level security/);
  });
});

describe('updateActivitiesVerification', () => {
  it('updates many rows with .in() and stamps every returned row', async () => {
    const { sb, calls } = fakeSb([{ data: [{ id: 'a1' }, { id: 'a2' }], error: null }]);
    const out = await updateActivitiesVerification(sb, ['a1', 'a2'], patch, 'sig');
    assert.equal(calls[0].filter, 'in');
    assert.deepEqual(calls[0].values, ['a1', 'a2']);
    assert.deepEqual(out.data.map((r) => r.verified_signature_data), ['sig', 'sig']);
  });

  it('retries once without the signature on a missing-schema error, and tolerates null data', async () => {
    const { sb, calls } = fakeSb([{ data: null, error: sigErr }, { data: null, error: null }]);
    const out = await updateActivitiesVerification(sb, ['a1'], patch, null);
    assert.equal(calls.length, 2);
    assert.ok(!('verified_signature_data' in calls[1].body));
    assert.deepEqual(out.data, []);
    assert.equal(out.error, null);
  });

  it('returns the error and no rows when the retry also fails', async () => {
    const { sb } = fakeSb([{ data: null, error: sigErr }, { data: null, error: { message: 'boom' } }]);
    const out = await updateActivitiesVerification(sb, ['a1'], patch, null);
    assert.deepEqual(out.data, []);
    assert.equal(out.error?.message, 'boom');
  });
});
