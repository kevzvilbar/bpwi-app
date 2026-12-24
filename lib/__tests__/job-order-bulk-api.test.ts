import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createJobOrdersBulk, precheckBulkJobOrders } from '../job-order-bulk-api.ts';

type Err = { message: string; code?: string } | null;

/** Minimal PostgREST-shaped fake: optional rpc(), insert(rows).select(), and select().eq().in()/not()/order()/range() chains. */
function fakeClient(opts: {
  insertImpl?: (rows: Record<string, unknown>[]) => { data: unknown[] | null; error: Err };
  rpcImpl?: (fn: string, args: Record<string, unknown>) => { data: unknown; error: Err };
  existing?: string[];
  open?: (string | null)[];
}): {
  client: () => SupabaseClient;
  insertCalls: Record<string, unknown>[][];
  rpcCalls: { fn: string; args: Record<string, unknown> }[];
} {
  const insertCalls: Record<string, unknown>[][] = [];
  const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: opts.rpcImpl
      ? async (fn: string, args: Record<string, unknown>) => {
          rpcCalls.push({ fn, args });
          return opts.rpcImpl!(fn, args);
        }
      : undefined,
    from(table: string) {
      assert.equal(table, 'job_orders');
      return {
        insert(rows: Record<string, unknown>[]) {
          insertCalls.push(rows);
          const out = opts.insertImpl
            ? opts.insertImpl(rows)
            : { data: rows.map((r, i) => ({ id: `id-${insertCalls.length}-${i}`, ...r })), error: null };
          return { select: async () => out };
        },
        select(cols: string) {
          const isNumbers = cols === 'jo_number';
          const result = isNumbers
            ? { data: (opts.existing ?? []).map((jo_number) => ({ jo_number })), error: null }
            : { data: (opts.open ?? []).map((account_number) => ({ account_number })), error: null };
          const chain: Record<string, unknown> = {
            eq: () => chain,
            in: () => (isNumbers ? Promise.resolve(result) : chain),
            not: () => chain,
            order: () => chain,
            range: () => Promise.resolve(result),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client: () => client, insertCalls, rpcCalls };
}

const row = (jo: string) => ({ jo_number: jo, title: `T ${jo}` });

describe('createJobOrdersBulk', () => {
  it('uses create_bulk_job_orders RPC when activityType is passed and returns grouped results', async () => {
    const { client, rpcCalls, insertCalls } = fakeClient({
      rpcImpl: (_fn, args) => ({
        data: {
          created: (args.p_rows as Record<string, unknown>[]).map((r, i) => ({ id: `rpc-${i}`, ...r })),
          failed: [{ joNumber: 'J-DUP', error: 'JO number already exists' }],
        },
        error: null,
      }),
    });
    const res = await createJobOrdersBulk(client, [row('J1'), row('J2')], {
      activityType: 'disconnection',
      batchLabel: ' Morning batch ',
    });
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].fn, 'create_bulk_job_orders');
    assert.equal(rpcCalls[0].args.p_activity_type, 'disconnection');
    assert.equal(rpcCalls[0].args.p_batch_label, 'Morning batch');
    assert.equal(insertCalls.length, 0);
    assert.equal(res.created.length, 2);
    assert.deepEqual(res.failed, [{ joNumber: 'J-DUP', error: 'JO number already exists' }]);
  });

  it('falls back to chunked inserts when create_bulk_job_orders RPC is not deployed', async () => {
    const { client, rpcCalls, insertCalls } = fakeClient({
      rpcImpl: () => ({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function public.create_bulk_job_orders' },
      }),
    });
    const res = await createJobOrdersBulk(client, [row('J1')], { activityType: 'reconnection' });
    assert.equal(rpcCalls.length, 1);
    assert.equal(insertCalls.length, 1);
    assert.equal(res.created.length, 1);
    assert.equal(res.failed.length, 0);
  });

  it('refuses assigned rows instead of falling back, because direct inserts would notify per job order', async () => {
    const { client, insertCalls } = fakeClient({
      rpcImpl: () => ({ data: null, error: { code: '42883', message: 'function create_bulk_job_orders does not exist' } }),
    });
    const res = await createJobOrdersBulk(client, [{ ...row('J1'), assigned_operator_ids: ['op-1'] }, row('J2')], {
      activityType: 'disconnection',
    });
    assert.equal(insertCalls.length, 0);
    assert.equal(res.created.length, 0);
    assert.deepEqual(res.failed.map((f) => f.joNumber), ['J1', 'J2']);
    assert.match(res.failed[0].error, /migration 087/);
  });

  it('inserts in chunks of 50 and returns every created row when using direct inserts', async () => {
    const { client, insertCalls } = fakeClient({});
    const rows = Array.from({ length: 120 }, (_, i) => row(`J${i}`));
    const res = await createJobOrdersBulk(client, rows);
    assert.equal(res.created.length, 120);
    assert.equal(res.failed.length, 0);
    assert.deepEqual(insertCalls.map((c) => c.length), [50, 50, 20]);
  });

  it('retries a failed chunk row by row so one duplicate does not block the rest', async () => {
    const { client } = fakeClient({
      insertImpl: (rows) =>
        rows.length > 1 || rows[0].jo_number === 'J1'
          ? { data: null, error: { message: 'duplicate key value violates unique constraint "job_orders_org_number_uidx"', code: '23505' } }
          : { data: rows.map((r) => ({ id: `ok-${String(r.jo_number)}`, ...r })), error: null },
    });
    const res = await createJobOrdersBulk(client, [row('J0'), row('J1'), row('J2')]);
    assert.deepEqual(res.created.map((r) => r.jo_number), ['J0', 'J2']);
    assert.deepEqual(res.failed, [{ joNumber: 'J1', error: 'JO number already exists' }]);
  });

  it('reports a thrown network error against every row of the chunk', async () => {
    const client = (() => {
      throw new Error('offline');
    }) as unknown as () => SupabaseClient;
    const res = await createJobOrdersBulk(client, [row('J0'), row('J1')]);
    assert.equal(res.created.length, 0);
    assert.deepEqual(res.failed.map((f) => f.joNumber), ['J0', 'J1']);
    assert.match(res.failed[0].error, /offline/);
  });
});

describe('precheckBulkJobOrders', () => {
  it('returns upper-cased existing JO numbers and normalized open accounts', async () => {
    const { client } = fakeClient({ existing: ['jo-2'], open: ['AC-9', null, '001 002'] });
    const { data, error } = await precheckBulkJobOrders(client, 'org-1', 'disconnection', ['JO-1', 'jo-2']);
    assert.equal(error, null);
    assert.deepEqual([...(data?.existingJoNumbers ?? [])], ['JO-2']);
    assert.deepEqual([...(data?.openAccountKeys ?? [])].sort(), ['001002', 'AC9']);
  });
});
