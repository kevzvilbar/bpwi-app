import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deletePmTaskScope,
  reschedulePmTaskDate,
  savePmTaskOrSeries,
  updatePmTaskFields,
  upsertPmActivityTypes,
} from '../pm-planner-api.ts';
import {
  createPmLocation,
  deletePmLocation,
  deleteRouteBase,
  mergePmLocationRpc,
  renamePmLocation,
  saveRouteBase,
  setPmLocationActive,
  setPmLocationMaxGensets,
} from '../site-locations-api.ts';
import {
  createGenset,
  deleteGenset,
  fetchGensetHistory,
  saveGensetEdit,
  swapGensetsRpc,
} from '../gensets-api.ts';
import type { GensetRow } from '../gensets.ts';
import type { RouteBaseRow } from '../route-bases.ts';

type RecordedCall = {
  table?: string;
  op: string;
  args: unknown[];
};

function makeChain(
  calls: RecordedCall[],
  table: string,
  responder: (op: string, chainCalls: RecordedCall[]) => unknown,
) {
  const localCalls: RecordedCall[] = [];
  const record = (op: string, args: unknown[]) => {
    const entry = { table, op, args };
    calls.push(entry);
    localCalls.push(entry);
  };
  const chain: Record<string, unknown> = {
    insert: (...args: unknown[]) => {
      record('insert', args);
      return chain;
    },
    update: (...args: unknown[]) => {
      record('update', args);
      return chain;
    },
    upsert: (...args: unknown[]) => {
      record('upsert', args);
      return chain;
    },
    delete: (...args: unknown[]) => {
      record('delete', args);
      return chain;
    },
    select: (...args: unknown[]) => {
      record('select', args);
      return chain;
    },
    eq: (...args: unknown[]) => {
      record('eq', args);
      return chain;
    },
    like: (...args: unknown[]) => {
      record('like', args);
      return chain;
    },
    gte: (...args: unknown[]) => {
      record('gte', args);
      return chain;
    },
    order: (...args: unknown[]) => {
      record('order', args);
      return chain;
    },
    limit: (...args: unknown[]) => {
      record('limit', args);
      return chain;
    },
    single: () => {
      record('single', []);
      return Promise.resolve(responder('single', localCalls));
    },
    then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
      Promise.resolve(responder('then', localCalls)).then(resolve, reject),
  };
  return chain;
}

describe('pm-planner-api', () => {
  it('savePmTaskOrSeries inserts split location series with completed_by_operator_ids and fails loudly on schema errors', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      from: (table: string) => makeChain(calls, table, () => ({ error: null })),
    } as unknown as SupabaseClient;

    const res = await savePmTaskOrSeries(() => sb, {
      orgId: 'org-1',
      activityType: 'pm_cleaning',
      title: 'Tank Wash',
      locations: ['Site A', 'Site B'],
      splitLocations: true,
      assetInput: '',
      gensets: [],
      assignees: ['op-1'],
      completedBy: ['op-1'],
      date: '2026-04-01',
      repeatDates: ['2026-04-01', '2026-04-08'],
      today: '2026-04-01',
      status: 'done',
      remarks: '  clean  ',
    });

    assert.equal(res.error, null);
    const inserts = calls.filter((c) => c.op === 'insert');
    assert.equal(inserts.length, 1);
    const firstRows = inserts[0].args[0] as Array<Record<string, unknown>>;
    assert.equal(firstRows.length, 4);
    assert.deepEqual(firstRows[0].locations, ['Site A']);
    assert.deepEqual(firstRows[0].completed_by_operator_ids, ['op-1']);
    assert.equal(firstRows[0].remarks, 'clean');
    assert.equal(firstRows[1].status, 'planned');
    assert.deepEqual(firstRows[1].completed_by_operator_ids, []);

    const failCalls: RecordedCall[] = [];
    const failSb = {
      from: (table: string) =>
        makeChain(failCalls, table, () => ({
          error: {
            code: '42703',
            message: 'column pm_tasks.completed_by_operator_ids does not exist',
          },
        })),
    } as unknown as SupabaseClient;
    const failed = await savePmTaskOrSeries(() => failSb, {
      orgId: 'org-1',
      activityType: 'pm_cleaning',
      title: 'Tank Wash',
      locations: ['Site A'],
      splitLocations: false,
      assetInput: '',
      gensets: [],
      assignees: ['op-1'],
      completedBy: ['op-1'],
      date: '2026-04-01',
      repeatDates: ['2026-04-01'],
      today: '2026-04-01',
      status: 'done',
      remarks: '',
    });
    assert.match(failed.error ?? '', /completed_by_operator_ids/);
    assert.equal(failCalls.filter((c) => c.op === 'insert').length, 1);
  });

  it('deletePmTaskScope handles one vs following scopes', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      from: (table: string) => makeChain(calls, table, () => ({ error: null })),
    } as unknown as SupabaseClient;

    const r1 = await deletePmTaskScope(() => sb, {
      scope: 'one',
      id: 'task-1',
      legacyKey: 'ser123-0',
      date: '2026-04-01',
    });
    assert.equal(r1.error, null);
    assert.ok(calls.some((c) => c.op === 'eq' && c.args[0] === 'id' && c.args[1] === 'task-1'));

    calls.length = 0;
    const r2 = await deletePmTaskScope(() => sb, {
      scope: 'following',
      id: 'task-1',
      legacyKey: 'ser123-2',
      date: '2026-04-15',
    });
    assert.equal(r2.error, null);
    assert.ok(calls.some((c) => c.op === 'like' && c.args[0] === 'legacy_key' && c.args[1] === 'ser123-%'));
    assert.ok(calls.some((c) => c.op === 'gte' && c.args[0] === 'scheduled_date' && c.args[1] === '2026-04-15'));
  });

  it('updatePmTaskFields surfaces completed_by_operator_ids errors loudly and reschedule/upsert succeed', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      from: (table: string) =>
        makeChain(calls, table, (_op, chain) => {
          if (
            table === 'pm_tasks' &&
            chain.some((c) => c.op === 'update' && 'completed_by_operator_ids' in (c.args[0] as Record<string, unknown>))
          ) {
            return { error: { message: 'Could not find the completed_by_operator_ids column' } };
          }
          return { error: null };
        }),
    } as unknown as SupabaseClient;

    const upd = await updatePmTaskFields(() => sb, 't-9', {
      status: 'done',
      completed_by_operator_ids: ['op-2'],
    });
    assert.match(upd.error ?? '', /completed_by_operator_ids/);
    const updates = calls.filter((c) => c.op === 'update');
    assert.equal(updates.length, 1);

    const resched = await reschedulePmTaskDate(() => sb, 't-9', '2026-05-01');
    assert.equal(resched.error, null);

    const upserted = await upsertPmActivityTypes(() => sb, [
      {
        organization_id: 'org-1',
        code: 'wash',
        label: 'Wash',
        short_label: 'W',
        color: '#000',
        sort_order: 1,
      },
    ]);
    assert.equal(upserted.error, null);
  });
});

describe('site-locations-api', () => {
  it('createPmLocation maps missing table error with default and custom messages and preserves code', async () => {
    const sbMissing = {
      from: (table: string) =>
        makeChain([], table, () => ({
          data: null,
          error: { code: '42P01', message: 'relation "public.pm_locations" does not exist' },
        })),
    } as unknown as SupabaseClient;

    const defaultRes = await createPmLocation(() => sbMissing, {
      organization_id: 'org-1',
      name: 'Well 1',
      sort_order: 1,
      site_type: 'well',
    });
    assert.equal(defaultRes.data, null);
    assert.match(defaultRes.error ?? '', /027_pm_locations\.sql/);
    assert.equal(defaultRes.code, '42P01');

    const customRes = await createPmLocation(
      () => sbMissing,
      { organization_id: 'org-1', name: 'Well 1', sort_order: 1, site_type: 'well' },
      { missingTableMessage: 'Custom missing table text' },
    );
    assert.equal(customRes.error, 'Custom missing table text');
  });

  it('maps missing-column migration hints on active toggle and genset capacity, and handles merge/rename/delete', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      from: (table: string) =>
        makeChain(calls, table, (_op, chain) => {
          const upd = chain.find((c) => c.op === 'update')?.args[0] as Record<string, unknown> | undefined;
          if (upd && 'is_active' in upd) {
            return { error: { code: '42703', message: 'column pm_locations.is_active does not exist' } };
          }
          if (upd && 'max_active_gensets' in upd) {
            return { error: { code: '42703', message: 'column pm_locations.max_active_gensets does not exist' } };
          }
          return { error: null };
        }),
      rpc: (fn: string, args: unknown) => {
        calls.push({ op: `rpc:${fn}`, args: [args] });
        return Promise.resolve({ data: { target_name: 'Main', activities_updated: 3 }, error: null });
      },
    } as unknown as SupabaseClient;

    const actErr = await setPmLocationActive(() => sb, 'loc-1', false);
    assert.match(actErr.error ?? '', /050_service_areas_and_site_topology\.sql/);

    const capErr = await setPmLocationMaxGensets(() => sb, 'loc-1', 2);
    assert.match(capErr.error ?? '', /055_non_destructive_seed_and_genset_hardening\.sql/);

    const merged = await mergePmLocationRpc(() => sb, 'loc-a', 'loc-b');
    assert.equal(merged.error, null);
    assert.equal(merged.data?.activities_updated, 3);

    assert.equal((await renamePmLocation(() => sb, 'loc-1', 'New Name')).error, null);
    assert.equal((await deletePmLocation(() => sb, 'loc-1')).error, null);
    assert.equal((await deleteRouteBase(() => sb, 'base-1')).error, null);
  });

  it('saveRouteBase clears previous default, reassigns operators, inserts and sorts', async () => {
    const calls: RecordedCall[] = [];
    const existing: RouteBaseRow[] = [
      { id: 'b1', name: 'Office', lat: 10.7, lng: 122.5, is_default: true, operator_ids: ['op-1', 'op-2'], sort_order: 0 },
    ];
    const sb = {
      from: (table: string) =>
        makeChain(calls, table, (op) => {
          if (op === 'single') {
            return {
              data: {
                id: 'b2',
                name: 'Pavia Base',
                lat: 10.8,
                lng: 122.55,
                is_default: true,
                operator_ids: ['op-2'],
                sort_order: 1,
              },
              error: null,
            };
          }
          return { error: null };
        }),
    } as unknown as SupabaseClient;

    const res = await saveRouteBase(() => sb, {
      orgId: 'org-1',
      targetId: null,
      name: 'Pavia Base',
      lat: 10.8,
      lng: 122.55,
      isDefault: true,
      operatorIds: ['op-2'],
      existingBases: existing,
    });

    assert.equal(res.error, null);
    assert.equal(res.savedRow?.id, 'b2');
    assert.equal(res.nextList?.length, 2);
    assert.equal(res.nextList?.[0].is_default, false);
    assert.deepEqual(res.nextList?.[0].operator_ids, ['op-1']);
    assert.deepEqual(res.nextList?.[1].operator_ids, ['op-2']);
  });
});

describe('gensets-api', () => {
  const sampleGenset: GensetRow = {
    id: 'g-1',
    control_no: 'GS-01',
    brand_model: 'Cummins',
    kva_rating: '100 kVA',
    fuel_type: 'diesel',
    status: 'active',
    current_location: 'Site A',
    notes: null,
  };

  it('createGenset reports missing table migration hint', async () => {
    const sb = {
      from: (table: string) =>
        makeChain([], table, () => ({
          data: null,
          error: { code: '42P01', message: 'relation "gensets" does not exist' },
        })),
    } as unknown as SupabaseClient;

    const res = await createGenset(() => sb, {
      orgId: 'org-1',
      controlNo: 'GS-02',
      kvaRating: '60 kVA',
      brandModel: 'Perkins',
      status: 'standby_yard',
      currentLocation: null,
    });
    assert.equal(res.data, null);
    assert.match(res.error ?? '', /033_genset_registry\.sql/);
  });

  it('saveGensetEdit reports metaSaved=true when metadata saves but transfer_genset RPC fails', async () => {
    const updatedRow: GensetRow = { ...sampleGenset, brand_model: 'CAT' };
    const sb = {
      from: (table: string) =>
        makeChain([], table, () => ({ data: updatedRow, error: null })),
      rpc: () => Promise.resolve({ data: null, error: { message: 'Site at capacity' } }),
    } as unknown as SupabaseClient;

    const res = await saveGensetEdit(() => sb, {
      original: sampleGenset,
      controlNo: 'GS-01',
      kvaRating: '100 kVA',
      brandModel: 'CAT',
      notes: null,
      status: 'active',
      nextLocation: 'Site B',
      metaChanged: true,
      transferChanged: true,
      reason: 'Rebalance',
    });

    assert.equal(res.metaSaved, true);
    assert.equal(res.latestRow?.brand_model, 'CAT');
    assert.equal(res.error, 'Site at capacity');
  });

  it('fetchGensetHistory falls back to genset_transfers when genset_assignments table is missing', async () => {
    const sb = {
      from: (table: string) =>
        makeChain([], table, () => {
          if (table === 'genset_assignments') {
            return {
              data: null,
              error: { code: '42P01', message: 'relation "genset_assignments" does not exist' },
            };
          }
          return {
            data: [
              {
                id: 'tr-1',
                genset_id: 'g-1',
                from_location: 'Site A',
                to_location: 'Site B',
                from_status: 'active',
                to_status: 'active',
                reason: 'Move',
                moved_by: null,
                moved_at: '2026-04-01T00:00:00Z',
              },
            ],
            error: null,
          };
        }),
    } as unknown as SupabaseClient;

    const res = await fetchGensetHistory(() => sb, 'g-1');
    assert.equal(res.error, null);
    assert.equal(res.assignments.length, 0);
    assert.equal(res.transfers.length, 1);
    assert.equal(res.transfers[0].to_location, 'Site B');
  });

  it('swapGensetsRpc and deleteGenset return expected payloads', async () => {
    const sb = {
      from: (table: string) => makeChain([], table, () => ({ error: null })),
      rpc: () =>
        Promise.resolve({
          data: { genset_a: sampleGenset, genset_b: { ...sampleGenset, id: 'g-2' } },
          error: null,
        }),
    } as unknown as SupabaseClient;

    const swapped = await swapGensetsRpc(() => sb, {
      gensetAId: 'g-1',
      gensetBId: 'g-2',
      reason: 'Swap',
    });
    assert.equal(swapped.error, null);
    assert.equal(swapped.gensetA?.id, 'g-1');
    assert.equal(swapped.gensetB?.id, 'g-2');

    const del = await deleteGenset(() => sb, 'g-1');
    assert.equal(del.error, null);
  });
});
