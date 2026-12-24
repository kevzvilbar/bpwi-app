import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchPumpFrequencyActivities } from '../activity-ops-api.ts';
import { precheckBulkJobOrders } from '../job-order-bulk-api.ts';

/** Supabase returns at most this many rows per request by default, whatever `.limit()` asks for. */
const MAX_ROWS = 1000;

/** Fake PostgREST query over `rows` that applies the server row cap to `.limit()` and `.range()`. */
function cappedClient(rows: Record<string, unknown>[]): () => SupabaseClient {
  const query = () => {
    let from = 0;
    let to = Number.POSITIVE_INFINITY;
    const chain: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown) =>
        resolve({ data: rows.slice(from, Math.min(to + 1, from + MAX_ROWS)), error: null }),
    };
    for (const name of ['select', 'eq', 'in', 'not', 'gte', 'order']) chain[name] = () => chain;
    chain.limit = (count: number) => {
      to = from + count - 1;
      return chain;
    };
    chain.range = (start: number, end: number) => {
      from = start;
      to = end;
      return chain;
    };
    return chain;
  };
  const client = { from: query } as unknown as SupabaseClient;
  return () => client;
}

describe('queries that can exceed the server row cap', () => {
  it('keeps the newest pump logs when there are more than 1,000', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: `pf-${i}` }));
    const res = await fetchPumpFrequencyActivities(cappedClient(rows), '2026-11-24');
    assert.equal(res.error, null);
    assert.equal(res.data?.length, 2500);
    assert.equal(res.data?.at(-1)?.id, 'pf-2499');
  });

  it('finds an open account beyond the first 1,000 job orders', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({ account_number: `AC-${i}` }));
    const res = await precheckBulkJobOrders(cappedClient(rows), 'org-1', 'disconnection', []);
    assert.equal(res.error, null);
    assert.equal(res.data?.openAccountKeys.size, 1500);
    assert.ok(res.data?.openAccountKeys.has('AC1499'));
  });
});
