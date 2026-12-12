import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deleteNwrbExtraProfile,
  fetchNwrbYearBundle,
  logNwrbMeterReplacement,
  markNwrbMeterReplacementReported,
  saveNwrbExtraProfile,
  saveNwrbSource,
  seedNwrbSourcesRpc,
  upsertNwrbDefaultPermittee,
  upsertNwrbMonthlyReadings,
  upsertNwrbQuarterlySubmission,
} from '../nwrb-api.ts';
import {
  deleteManualConsumableMovement,
  fetchConsumableMovementsPage,
  fetchConsumableSiteBalancesRpc,
  insertConsumableMovements,
  isMissingTransferGroupErr,
  saveConsumableItem,
  setConsumableItemActive,
  updateManualConsumableMovement,
} from '../inventory-api.ts';
import {
  createEditGrant,
  deleteHoliday,
  deleteSetupTableRow,
  fetchRecentAuditLogs,
  revokeEditGrant,
  saveOrgAllowedSignupDomains,
  saveSetupTableRow,
  setDelegatedApprover,
  updateDepartmentHeadContact,
  upsertHoliday,
  upsertHolidayBatch,
} from '../setup-api.ts';
import {
  fetchRecentNotifications,
  fetchUnreadNotificationsCount,
  markNotificationRead,
  markNotificationsReadBatch,
} from '../notifications-api.ts';
import type { ConsumableItemRow } from '../inventory.ts';
import type { NwrbSourceRow } from '../nwrb-extraction.ts';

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
    in: (...args: unknown[]) => {
      record('in', args);
      return chain;
    },
    is: (...args: unknown[]) => {
      record('is', args);
      return chain;
    },
    not: (...args: unknown[]) => {
      record('not', args);
      return chain;
    },
    or: (...args: unknown[]) => {
      record('or', args);
      return chain;
    },
    gte: (...args: unknown[]) => {
      record('gte', args);
      return chain;
    },
    lte: (...args: unknown[]) => {
      record('lte', args);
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
    range: (...args: unknown[]) => {
      record('range', args);
      return chain;
    },
    single: () => {
      record('single', []);
      return Promise.resolve(responder('single', localCalls));
    },
    maybeSingle: () => {
      record('maybeSingle', []);
      return Promise.resolve(responder('maybeSingle', localCalls));
    },
    then: (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
      Promise.resolve(responder('then', localCalls)).then(resolve, reject),
  };
  return chain;
}

describe('nwrb-api', () => {
  it('fetchNwrbYearBundle falls back to legacy source columns and detects missing NWRB schema', async () => {
    let sourceReads = 0;
    const sbLegacy = {
      from: (table: string) =>
        makeChain([], table, () => {
          if (table === 'nwrb_sources') {
            sourceReads += 1;
            if (sourceReads === 1) {
              return {
                data: null,
                error: { code: '42703', message: 'column nwrb_sources.permittee_profile_id does not exist' },
              };
            }
            return { data: [{ id: 'src-1', source_name: 'Well 1' }], error: null };
          }
          if (table === 'nwrb_permittee_profiles') {
            return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
          }
          return { data: table === 'nwrb_permittee_profile' ? null : [], error: null };
        }),
    } as unknown as SupabaseClient;

    const bundle = await fetchNwrbYearBundle(() => sbLegacy, 'org-1', 2026);
    assert.equal(bundle.schemaMissing, false);
    assert.equal(bundle.error, null);
    assert.equal(bundle.sources.length, 1);
    assert.equal(bundle.profiles.length, 0);
    assert.equal(sourceReads, 2);

    const sbMissing = {
      from: (table: string) =>
        makeChain([], table, () => {
          if (table === 'nwrb_sources') {
            return {
              data: null,
              error: { code: '42P01', message: 'relation "public.nwrb_sources" does not exist' },
            };
          }
          return { data: null, error: null };
        }),
    } as unknown as SupabaseClient;

    const missing = await fetchNwrbYearBundle(() => sbMissing, 'org-1', 2026);
    assert.equal(missing.schemaMissing, true);
    assert.equal(missing.error, null);
  });

  it('saveNwrbExtraProfile releases unchecked sources and assigns checked ones', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      from: (table: string) =>
        makeChain(calls, table, (op) => {
          if (op === 'single') return { data: { id: 'prof-new' }, error: null };
          return { error: null };
        }),
    } as unknown as SupabaseClient;

    const sources = [
      { id: 's1', permittee_profile_id: 'prof-1' },
      { id: 's2', permittee_profile_id: null },
    ] as unknown as NwrbSourceRow[];

    const res = await saveNwrbExtraProfile(() => sb, {
      profileKey: 'prof-1',
      isNewProfile: false,
      row: { profile_name: 'Pavia' },
      sources,
      assignedSourceIds: ['s2'],
    });

    assert.equal(res.error, null);
    assert.equal(res.profileId, 'prof-1');
    const sourceUpdates = calls.filter((c) => c.table === 'nwrb_sources' && c.op === 'update');
    assert.equal(sourceUpdates.length, 2);
    assert.deepEqual(sourceUpdates[0].args[0], { permittee_profile_id: null });
    assert.deepEqual(sourceUpdates[1].args[0], { permittee_profile_id: 'prof-1' });
  });

  it('logNwrbMeterReplacement updates source serial when newSerialTrimmed is provided, and helper mutations succeed', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      from: (table: string) =>
        makeChain(calls, table, (op) => {
          if (op === 'single') return { data: { id: 'src-new' }, error: null };
          return { error: null };
        }),
      rpc: () => Promise.resolve({ data: 4, error: null }),
    } as unknown as SupabaseClient;

    const rep = await logNwrbMeterReplacement(() => sb, {
      row: { source_id: 's1', new_serial_no: 'SN-99' },
      sourceId: 's1',
      newSerialTrimmed: 'SN-99',
    });
    assert.equal(rep.error, null);
    assert.ok(calls.some((c) => c.table === 'nwrb_sources' && c.op === 'update'));

    assert.equal((await upsertNwrbMonthlyReadings(() => sb, [{ source_id: 's1' }])).error, null);
    assert.deepEqual(await seedNwrbSourcesRpc(() => sb, 'org-1'), { count: 4, error: null });
    assert.equal((await upsertNwrbQuarterlySubmission(() => sb, { source_id: 's1' })).error, null);
    assert.equal((await upsertNwrbDefaultPermittee(() => sb, { organization_id: 'org-1' })).error, null);
    assert.equal((await deleteNwrbExtraProfile(() => sb, 'prof-1')).error, null);
    assert.deepEqual(await saveNwrbSource(() => sb, '__new__', { source_name: 'W2' }), {
      id: 'src-new',
      error: null,
    });
    assert.equal((await markNwrbMeterReplacementReported(() => sb, 'r1', '2026-04-01')).error, null);
  });
});

describe('inventory-api', () => {
  it('insertConsumableMovements retries without transfer_group_id on 42703 error', async () => {
    assert.equal(isMissingTransferGroupErr({ code: '42703', message: 'missing transfer_group_id' }), true);
    const calls: RecordedCall[] = [];
    let attempt = 0;
    const sb = {
      from: (table: string) =>
        makeChain(calls, table, () => {
          attempt += 1;
          if (attempt === 1) {
            return { data: null, error: { code: '42703', message: 'column transfer_group_id does not exist' } };
          }
          return { data: [{ id: 'mv-1' }], error: null };
        }),
    } as unknown as SupabaseClient;

    const res = await insertConsumableMovements(() => sb, [
      {
        organization_id: 'org-1',
        item_id: 'it-1',
        site_name: 'Plant',
        movement_type: 'delivery',
        quantity_delta: 10,
        movement_date: '2026-04-01',
        transfer_group_id: 'tg-1',
        reference_no: null,
        notes: null,
        created_by: 'u-1',
      },
    ]);

    assert.equal(res.error, null);
    assert.equal(res.rows.length, 1);
    const inserts = calls.filter((c) => c.op === 'insert');
    assert.equal(inserts.length, 2);
    assert.equal('transfer_group_id' in (inserts[1].args[0] as Array<Record<string, unknown>>)[0], false);
  });

  it('updateManualConsumableMovement reports locked error on empty rows and deleteManualConsumableMovement supports paired transfer', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      from: (table: string) =>
        makeChain(calls, table, (_op, chain) => {
          if (chain.some((c) => c.op === 'update')) return { data: [], error: null };
          return { data: [{ id: 'm1' }, { id: 'm2' }], error: null };
        }),
    } as unknown as SupabaseClient;

    const upd = await updateManualConsumableMovement(() => sb, 'm1', {
      item_id: 'it-1',
      site_name: 'Plant',
      movement_type: 'delivery',
      quantity_delta: 5,
      movement_date: '2026-04-01',
      reference_no: null,
      notes: null,
    });
    assert.match(upd.error ?? '', /deleted or locked/i);

    const del = await deleteManualConsumableMovement(() => sb, {
      id: 'm1',
      transferGroupId: 'tg-9',
      isPairedTransfer: true,
    });
    assert.equal(del.error, null);
    assert.equal(del.deletedRows.length, 2);
    assert.ok(calls.some((c) => c.op === 'eq' && c.args[0] === 'transfer_group_id' && c.args[1] === 'tg-9'));
  });

  it('fetchConsumableSiteBalancesRpc tolerates missing rpc, and page/item helpers work', async () => {
    const sbNoRpc = {} as unknown as SupabaseClient;
    assert.equal(await fetchConsumableSiteBalancesRpc(() => sbNoRpc), null);

    const calls: RecordedCall[] = [];
    const sb = {
      rpc: () => Promise.resolve({ data: [{ item_id: 'it-1', site_name: 'Plant', balance: 4 }], error: null }),
      from: (table: string) =>
        makeChain(calls, table, (op) => {
          if (op === 'single') return { data: { id: 'it-1', name: 'Chlorine', is_active: false }, error: null };
          return { data: [{ id: 'mv-1' }], count: 12, error: null };
        }),
    } as unknown as SupabaseClient;

    const balances = await fetchConsumableSiteBalancesRpc(() => sb);
    assert.equal(balances?.length, 1);

    const page = await fetchConsumableMovementsPage(() => sb, {
      from: 0,
      to: 24,
      source: 'manual',
      itemId: 'it-1',
      searchQuery: 'Chlorine',
      items: [{ id: 'it-1', name: 'Chlorine' } as ConsumableItemRow],
    });
    assert.equal(page.error, null);
    assert.equal(page.count, 12);
    assert.ok(calls.some((c) => c.op === 'is' && c.args[0] === 'activity_id'));
    assert.ok(calls.some((c) => c.op === 'or'));

    const saved = await saveConsumableItem(() => sb, {
      orgId: 'org-1',
      name: 'Chlorine',
      category: 'chemical',
      unit: 'kg',
      lowStockThreshold: 5,
      unitCost: 100,
    });
    assert.equal(saved.error, null);
    const toggled = await setConsumableItemActive(() => sb, 'it-1', false);
    assert.equal(toggled.error, null);
  });
});

describe('setup-api & notifications-api', () => {
  it('saveSetupTableRow validates user_profiles id and unsupported tables; deleteSetupTableRow maps FK errors', async () => {
    const sb = {
      from: (table: string) =>
        makeChain([], table, () => ({
          data: null,
          error: { message: 'update or delete violates foreign key constraint' },
        })),
    } as unknown as SupabaseClient;

    const missingId = await saveSetupTableRow(() => sb, 'user_profiles', 'org-1', { role: 'admin' });
    assert.match(missingId.error ?? '', /User profile id is required/);

    const badTable = await saveSetupTableRow(() => sb, 'unknown_tbl', 'org-1', {});
    assert.match(badTable.error ?? '', /Unsupported setup table/);

    const fkOp = await deleteSetupTableRow(() => sb, 'operators', 'op-1');
    assert.match(fkOp.error ?? '', /Use Deactivate instead/);

    const fkShift = await deleteSetupTableRow(() => sb, 'shift_types', 'sh-1');
    assert.match(fkShift.error ?? '', /still used in the schedule/);
  });

  it('revokeEditGrant attaches auth.user.id and admin helpers succeed', async () => {
    const calls: RecordedCall[] = [];
    const sb = {
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'admin-42' } } }) },
      from: (table: string) =>
        makeChain(calls, table, (op) => {
          if (op === 'single') return { data: { id: 'row-1' }, error: null };
          return { data: [{ id: 'row-1' }], error: null };
        }),
    } as unknown as SupabaseClient;

    const rev = await revokeEditGrant<{ id: string }>(() => sb, 'gr-1');
    assert.equal(rev.error, null);
    const revokeUpdate = calls.find((c) => c.table === 'edit_grants' && c.op === 'update');
    assert.equal((revokeUpdate?.args[0] as Record<string, unknown>).revoked_by, 'admin-42');

    assert.equal((await saveOrgAllowedSignupDomains(() => sb, 'org-1', ['bpwi.ph'])).error, null);
    assert.equal((await fetchRecentAuditLogs(() => sb, 20)).data.length, 1);
    assert.equal((await updateDepartmentHeadContact(() => sb, 'u-1', 'Head', '0917')).error, null);
    assert.equal((await setDelegatedApprover(() => sb, 'u-1', true)).error, null);
    assert.equal(
      (
        await createEditGrant(() => sb, {
          organization_id: 'org-1',
          user_id: 'u-1',
          starts_at: '2026-04-01T00:00:00Z',
          ends_at: '2026-04-02T00:00:00Z',
          date_from: null,
          date_to: null,
          note: null,
        })
      ).error,
      null,
    );
    assert.equal(
      (
        await upsertHoliday(() => sb, {
          organization_id: 'org-1',
          holiday_date: '2026-01-01',
          name: 'New Year',
          holiday_type: 'regular',
        })
      ).error,
      null,
    );
    assert.equal(
      (
        await upsertHolidayBatch(() => sb, [
          {
            organization_id: 'org-1',
            holiday_date: '2026-01-01',
            name: 'New Year',
            holiday_type: 'regular',
          },
        ])
      ).data.length,
      1,
    );
    assert.equal((await deleteHoliday(() => sb, 'h-1')).error, null);
  });

  it('notifications-api fetches counts/items and catches thrown errors cleanly', async () => {
    const sbOk = {
      from: (table: string) =>
        makeChain([], table, () => ({
          count: 3,
          data: [{ id: 'n1', kind: 'info', title: 'Hi', body: null, href: null, is_read: false, created_at: '2026-04-01' }],
          error: null,
        })),
    } as unknown as SupabaseClient;

    assert.equal(await fetchUnreadNotificationsCount(() => sbOk), 3);
    assert.equal((await fetchRecentNotifications(() => sbOk, 10))?.length, 1);
    assert.deepEqual(await markNotificationRead(() => sbOk, 'n1'), { ok: true });
    assert.deepEqual(await markNotificationsReadBatch(() => sbOk, ['n1', 'n2']), { ok: true });

    const sbThrow = {
      from: () => {
        throw new Error('network down');
      },
    } as unknown as SupabaseClient;
    assert.deepEqual(await markNotificationRead(() => sbThrow, 'n1'), { ok: false });
    assert.deepEqual(await markNotificationsReadBatch(() => sbThrow, ['n1']), { ok: false });
  });
});
