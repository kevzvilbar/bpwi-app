import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearLegacyPaviaMaterialOverrides,
  deletePaviaCostRate,
  fetchPaviaPlantTabData,
  savePaviaDailyReading,
  savePaviaPlantConfig,
  upsertPaviaCostRate,
  verifyPaviaDailyReading,
} from '../pavia-plant-api.ts';
import {
  createDraftChangeRequest,
  discardChangeRequest,
  submitChangeRequestRpc,
} from '../roster-api.ts';
import {
  approveChangeRequestRpc,
  createJobOrderRow,
  fetchActiveEditGrant,
  fetchActivityPrintSignatures,
  fetchJobOrderPrintSignatures,
  fetchVerifierProfileLookup,
  insertShiftHandoverRow,
  rejectChangeRequestRpc,
  updateJobOrderStatusRow,
} from '../field-ops-api.ts';

type QueryResult = { data?: unknown; error: { code?: string; message: string } | null };

interface RecordedCall {
  kind: 'table' | 'rpc';
  name: string;
  op: string;
  selectCols?: string;
  payload?: unknown;
  filters: Array<[string, ...unknown[]]>;
}

function makeMockSupabase(
  handler: (call: RecordedCall) => QueryResult | Promise<QueryResult>,
) {
  const calls: RecordedCall[] = [];

  const sb = {
    from(table: string) {
      const rec: RecordedCall = { kind: 'table', name: table, op: 'select', filters: [] };
      const execute = () => {
        calls.push({ ...rec, filters: [...rec.filters] });
        return Promise.resolve(handler(rec));
      };
      const chain: Record<string, unknown> = {
        select(cols: string) {
          rec.selectCols = cols;
          return chain;
        },
        insert(payload: unknown) {
          rec.op = 'insert';
          rec.payload = payload;
          return chain;
        },
        update(payload: unknown) {
          rec.op = 'update';
          rec.payload = payload;
          return chain;
        },
        upsert(payload: unknown) {
          rec.op = 'upsert';
          rec.payload = payload;
          return chain;
        },
        delete() {
          rec.op = 'delete';
          return chain;
        },
        eq(col: string, val: unknown) {
          rec.filters.push(['eq', col, val]);
          return chain;
        },
        in(col: string, vals: unknown) {
          rec.filters.push(['in', col, vals]);
          return chain;
        },
        gte(col: string, val: unknown) {
          rec.filters.push(['gte', col, val]);
          return chain;
        },
        lte(col: string, val: unknown) {
          rec.filters.push(['lte', col, val]);
          return chain;
        },
        lt(col: string, val: unknown) {
          rec.filters.push(['lt', col, val]);
          return chain;
        },
        gt(col: string, val: unknown) {
          rec.filters.push(['gt', col, val]);
          return chain;
        },
        is(col: string, val: unknown) {
          rec.filters.push(['is', col, val]);
          return chain;
        },
        order(col: string, opts?: unknown) {
          rec.filters.push(['order', col, opts]);
          return chain;
        },
        limit(n: number) {
          rec.filters.push(['limit', n]);
          return chain;
        },
        range(from: number, to: number) {
          rec.filters.push(['range', from, to]);
          return chain;
        },
        single() {
          return execute();
        },
        maybeSingle() {
          return execute();
        },
        then(onFulfilled: (v: QueryResult) => unknown, onRejected?: (e: unknown) => unknown) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
    rpc(fn: string, params?: unknown) {
      const rec: RecordedCall = { kind: 'rpc', name: fn, op: 'rpc', payload: params, filters: [] };
      calls.push(rec);
      return Promise.resolve(handler(rec));
    },
  };

  return {
    getClient: () => sb as unknown as SupabaseClient,
    calls,
  };
}

describe('lib/pavia-plant-api', () => {
  it('fetchPaviaPlantTabData detects missing pavia table schema cleanly', async () => {
    const { getClient } = makeMockSupabase((call) => {
      if (call.name === 'pavia_plant_daily_readings') {
        return { data: null, error: { code: '42P01', message: 'relation "pavia_plant_daily_readings" does not exist' } };
      }
      return { data: [], error: null };
    });

    const bundle = await fetchPaviaPlantTabData(getClient, {
      orgId: 'org-1',
      fromDate: '2026-04-01',
      toDate: '2026-04-10',
      canManageCosts: true,
      plantActivityTypes: ['chemical_dosing'],
    });

    assert.equal(bundle.schemaMissing, true);
    assert.equal(bundle.error, null);
    assert.deepEqual(bundle.readings, []);
  });

  it('fetchPaviaPlantTabData omits unit_cost & cost rates for non-cost-managers and maps unit costs for cost-managers', async () => {
    const { getClient: getClientMgr, calls: mgrCalls } = makeMockSupabase((call) => {
      if (call.name === 'consumable_items') {
        return {
          data: [
            { id: 'c1', code: 'PAC', name: 'PAC', unit: 'kg', low_stock_threshold: 50, unit_cost: 42.5 },
            { id: 'c2', code: 'CHL', name: 'Chlorine', unit: 'kg', low_stock_threshold: 20, unit_cost: null },
          ],
          error: null,
        };
      }
      if (call.name === 'pavia_plant_cost_rates') {
        return { data: [{ id: 'r1', effective_date: '2026-04-01', power_rate_php_per_kwh: 11.2 }], error: null };
      }
      return { data: [], error: null };
    });

    const mgrBundle = await fetchPaviaPlantTabData(getClientMgr, {
      orgId: 'org-1',
      fromDate: '2026-04-01',
      toDate: '2026-04-10',
      canManageCosts: true,
      plantActivityTypes: ['chemical_dosing'],
    });
    assert.equal(mgrBundle.unitCostsByCode.get('PAC'), 42.5);
    assert.equal(mgrBundle.unitCostsByCode.has('CHL'), false);
    assert.equal(mgrBundle.rateHistory.length, 1);
    const mgrItemCall = mgrCalls.find((c) => c.name === 'consumable_items');
    assert.ok(mgrItemCall?.selectCols?.includes('unit_cost'));

    const { getClient: getClientOp, calls: opCalls } = makeMockSupabase(() => ({ data: [], error: null }));
    await fetchPaviaPlantTabData(getClientOp, {
      orgId: 'org-1',
      fromDate: '2026-04-01',
      toDate: '2026-04-10',
      canManageCosts: false,
      plantActivityTypes: ['chemical_dosing'],
    });
    const opItemCall = opCalls.find((c) => c.name === 'consumable_items');
    assert.equal(opItemCall?.selectCols?.includes('unit_cost'), false);
    assert.equal(opCalls.some((c) => c.name === 'pavia_plant_cost_rates'), false);
  });

  it('savePaviaPlantConfig retries with legacy payload on missing migration 057 columns', async () => {
    let attempt = 0;
    const { getClient, calls } = makeMockSupabase((call) => {
      if (call.name === 'pavia_plant_config') {
        attempt += 1;
        if (attempt === 1) {
          return { data: null, error: { code: '42703', message: 'column "custom_meters" does not exist' } };
        }
        return { data: { organization_id: 'org-1', rated_capacity_m3_per_day: 2400 }, error: null };
      }
      return { data: null, error: null };
    });

    const res = await savePaviaPlantConfig(getClient, {
      basePayload: { organization_id: 'org-1', rated_capacity_m3_per_day: 2400 },
      fullPayload: { organization_id: 'org-1', rated_capacity_m3_per_day: 2400, custom_meters: [] },
      belcySerialFallback: 'BELCY-01',
      cleanedLabels: { intake_raw_m3: 'Intake Main' },
      cleanedCustom: [],
    });

    assert.equal(res.error, null);
    assert.equal(calls.filter((c) => c.name === 'pavia_plant_config').length, 2);
    assert.equal(res.data?.belcy_meter_serial, 'BELCY-01');
    assert.deepEqual(res.data?.meter_labels, { intake_raw_m3: 'Intake Main' });
  });

  it('savePaviaDailyReading retries with legacy payload on missing column errors', async () => {
    let attempt = 0;
    const { getClient, calls } = makeMockSupabase(() => {
      attempt += 1;
      if (attempt === 1) {
        return { data: null, error: { code: 'PGRST204', message: 'Could not find the active_pumps column' } };
      }
      return { data: { id: 'rd-1', reading_date: '2026-04-05' }, error: null };
    });

    const res = await savePaviaDailyReading(getClient, {
      fullPayload: { reading_date: '2026-04-05', active_pumps: { booster: true } },
      legacyPayload: { reading_date: '2026-04-05' },
    });

    assert.equal(res.error, null);
    assert.equal(res.data?.id, 'rd-1');
    assert.equal(calls.length, 2);
  });

  it('verifyPaviaDailyReading, upsertPaviaCostRate, clearLegacyPaviaMaterialOverrides, deletePaviaCostRate delegate properly', async () => {
    const { getClient, calls } = makeMockSupabase((call) => {
      if (call.op === 'delete') return { error: null };
      if (call.name === 'pavia_plant_cost_rates' && call.op === 'update') {
        return { data: [{ id: 'r1' }], error: null };
      }
      return { data: { id: 'ok-1' }, error: null };
    });

    const v = await verifyPaviaDailyReading(getClient, 'rd-1', 'u-1');
    assert.equal(v.error, null);
    assert.equal(v.data?.id, 'ok-1');

    const u = await upsertPaviaCostRate(getClient, { organization_id: 'org-1', effective_date: '2026-04-01' });
    assert.equal(u.error, null);

    const cl = await clearLegacyPaviaMaterialOverrides(getClient, ['r1'], { alum_php_per_kg: null });
    assert.equal(cl.error, null);
    assert.equal(cl.data.length, 1);

    const d = await deletePaviaCostRate(getClient, 'r1');
    assert.equal(d.error, null);
    assert.equal(calls.length, 4);
  });
});

describe('lib/roster-api', () => {
  it('creates, submits, and discards draft change requests cleanly', async () => {
    const { getClient, calls } = makeMockSupabase((call) => {
      if (call.kind === 'table' && call.op === 'insert') {
        return { data: { id: 'cr-42' }, error: null };
      }
      return { data: null, error: null };
    });

    const created = await createDraftChangeRequest(getClient, {
      orgId: 'org-1',
      userId: 'u-1',
      month: '2026-04',
    });
    assert.deepEqual(created, { id: 'cr-42', error: null });

    const submitted = await submitChangeRequestRpc(getClient, 'cr-42', 'Please review');
    assert.deepEqual(submitted, { error: null });

    const discarded = await discardChangeRequest(getClient, 'cr-42');
    assert.deepEqual(discarded, { error: null });

    assert.equal(calls[1].kind, 'rpc');
    assert.equal(calls[1].name, 'submit_change_request');
    assert.equal(calls[2].op, 'delete');
  });
});

describe('lib/field-ops-api', () => {
  it('createJobOrderRow and updateJobOrderStatusRow strip signature columns on legacy schema fallback', async () => {
    let insertAttempts = 0;
    let updateAttempts = 0;
    const { getClient, calls } = makeMockSupabase((call) => {
      if (call.name === 'job_orders' && call.op === 'insert') {
        insertAttempts += 1;
        if (insertAttempts === 1) {
          return {
            data: null,
            error: { code: '42703', message: 'column "prepared_signature_data" of relation "job_orders" does not exist' },
          };
        }
        return { data: { id: 'jo-1', jo_number: 'JO-001', status: 'pending' }, error: null };
      }
      if (call.name === 'job_orders' && call.op === 'update') {
        updateAttempts += 1;
        if (updateAttempts === 1) {
          return {
            data: null,
            error: { code: '42703', message: 'column "verified_signature_data" of relation "job_orders" does not exist' },
          };
        }
        return { data: { id: 'jo-1', jo_number: 'JO-001', status: 'completed' }, error: null };
      }
      return { data: null, error: null };
    });

    const created = await createJobOrderRow(
      getClient,
      { title: 'Leak', prepared_signature_data: 'data:image/png;base64,AAA' },
      'data:image/png;base64,AAA',
    );
    assert.equal(created.error, null);
    assert.equal(created.data?.prepared_signature_data, 'data:image/png;base64,AAA');
    assert.equal(insertAttempts, 2);
    assert.equal('prepared_signature_data' in (calls[1].payload as Record<string, unknown>), false);

    const updated = await updateJobOrderStatusRow(getClient, 'jo-1', {
      status: 'completed',
      completed_at: '2026-04-05T10:00:00Z',
      verified_signature_data: 'data:image/png;base64,BBB',
    });
    assert.equal(updated.error, null);
    assert.equal(updated.data?.verified_signature_data, 'data:image/png;base64,BBB');
    assert.equal(updateAttempts, 2);
  });

  it('handles change request review RPCs, shift handover insert, edit grant, and print signature lookups', async () => {
    let actSigAttempt = 0;
    const { getClient } = makeMockSupabase((call) => {
      if (call.kind === 'rpc' && call.name === 'approve_change_request') {
        return { data: { applied: 3 }, error: null };
      }
      if (call.kind === 'rpc' && call.name === 'reject_change_request') {
        return { data: null, error: { message: 'Already reviewed' } };
      }
      if (call.name === 'shift_handovers') {
        return { data: { id: 'sh-1', notes: 'All normal' }, error: null };
      }
      if (call.name === 'edit_grants') {
        return {
          data: [{ starts_at: '2026-04-01T00:00:00Z', ends_at: '2026-04-02T00:00:00Z', date_from: null, date_to: null, note: 'Audit' }],
          error: null,
        };
      }
      if (call.name === 'daily_activities') {
        actSigAttempt += 1;
        if (actSigAttempt === 1) {
          return { data: null, error: { code: '42703', message: 'column "prepared_signature_data" does not exist' } };
        }
        return { data: { signature_data: 'sig-legacy' }, error: null };
      }
      if (call.name === 'job_orders') {
        return { data: { prepared_signature_data: 'sig-p', verified_signature_data: 'sig-v' }, error: null };
      }
      if (call.name === 'user_profiles') {
        return { data: { id: 'u-9', full_name: 'Engr. Cruz', job_title: 'Supervisor', role: 'manager' }, error: null };
      }
      return { data: null, error: null };
    });

    const approved = await approveChangeRequestRpc<{ applied: number }>(getClient, {
      requestId: 'cr-1',
      approveIds: ['i-1'],
      rejectIds: null,
      reviewNotes: 'OK',
      forceConflicts: false,
      allowSelfOverride: false,
    });
    assert.deepEqual(approved, { data: { applied: 3 }, error: null });

    const rejected = await rejectChangeRequestRpc(getClient, 'cr-1', 'Conflict');
    assert.deepEqual(rejected, { error: 'Already reviewed' });

    const handover = await insertShiftHandoverRow(getClient, { notes: 'All normal' });
    assert.equal(handover.error, null);
    assert.equal(handover.data?.id, 'sh-1');

    const grant = await fetchActiveEditGrant(getClient, 'u-1', '2026-04-01T12:00:00Z');
    assert.equal(grant?.note, 'Audit');

    const actSigs = await fetchActivityPrintSignatures(getClient, 'act-1');
    assert.deepEqual(actSigs, { signature: 'sig-legacy', prepared: null, verified: null });

    const joSigs = await fetchJobOrderPrintSignatures(getClient, 'jo-1');
    assert.deepEqual(joSigs, { prepared: 'sig-p', verified: 'sig-v' });

    const verifier = await fetchVerifierProfileLookup<{ full_name: string }>(getClient, 'u-9');
    assert.equal(verifier?.full_name, 'Engr. Cruz');
  });
});
