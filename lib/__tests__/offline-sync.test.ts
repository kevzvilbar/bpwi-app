import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBackoffDelayMs,
  describeQueuedActivity,
  describeQueuedMutation,
  describeQueuedReport,
  describeSignOutOfflineWarning,
  extractOfflineBlobId,
  findCoalescableActivityIndex,
  findCoalescableMutationIndex,
  findCoalescableReportIndex,
  formatQueueAgeLabel,
  getOldestQueuedAt,
  isItemNeedsAttention,
  isItemReadyForAutoRetry,
  shouldFlushItem,
  isOwnedByUser,
  isSyncConflictError,
  MAX_OFFLINE_SYNC_ATTEMPTS,
  OFFLINE_BLOB_PREFIX,
  rowAlreadyMatchesPatch,
  syncQueuedActivity,
  syncQueuedJobOrderStatus,
  syncQueuedPaviaDailyReading,
  syncQueuedPmTaskStatus,
  syncQueuedReport,
  syncQueuedShiftHandover,
  withOutboxFlushLock,
  type PhotoUploader,
} from '../offline-sync-core.ts';

type Err = { code?: string; message: string } | null;

/** Minimal in-memory stand-in for the Supabase client calls the sync uses. */
function fakeSb(
  opts: {
    insertFailsOnce?: boolean;
    updateFailsOnce?: boolean;
    pmError?: boolean;
    updateError?: boolean;
    pmMissingCol?: boolean;
    pmTasks?: Array<Record<string, unknown>>;
  } = {},
) {
  const rows = new Map<string, Record<string, unknown>>();
  const pm: Array<{ table: string; id?: string; patch: Record<string, unknown> }> = [];
  const updates: Array<{
    table: string;
    id: string | undefined;
    patch: Record<string, unknown>;
    eqFilters: Array<{ column: string; value: string | undefined }>;
  }> = [];
  let insertCalls = 0;
  let failNext = Boolean(opts.insertFailsOnce);
  let failNextUpdate = Boolean(opts.updateFailsOnce);
  const sb = {
    from(table: string) {
      return {
        insert(body: Record<string, unknown>) {
          return {
            select: () => ({
              single: async () => {
                insertCalls += 1;
                if (failNext) {
                  failNext = false;
                  // the write landed but the response was lost -> client sees a network error
                  rows.set(body.id as string, body);
                  return { data: null, error: { message: 'network' } as Err };
                }
                if (rows.has(body.id as string)) {
                  return { data: null, error: { code: '23505', message: 'duplicate key' } as Err };
                }
                rows.set(body.id as string, body);
                return { data: body, error: null as Err };
              },
            }),
          };
        },
        upsert(body: Record<string, unknown>, _opts?: { onConflict?: string }) {
          return {
            select: () => ({
              single: async () => {
                const key = `${table}:${String(body.organization_id ?? '')}:${String(body.reading_date ?? body.id ?? '')}`;
                const saved = { id: (body.id as string) ?? key, ...body };
                rows.set(key, saved);
                return { data: saved, error: null as Err };
              },
            }),
          };
        },
        select: () => ({
          eq: (col: string, val: string) => ({
            maybeSingle: async () => {
              if (table === 'pm_tasks' && opts.pmTasks) {
                const found = opts.pmTasks.find((t) => t.id === val) ?? null;
                return { data: found, error: null as Err };
              }
              return { data: rows.get(val) ?? null, error: null as Err };
            },
            gte: () => ({
              lte: async () => ({
                data: (opts.pmTasks ?? []).filter((t) => col !== 'status' || t.status === val),
                error: null as Err,
              }),
            }),
          }),
        }),
        update(patch: Record<string, unknown>) {
          const eqFilters: Array<{ column: string; value: string | undefined }> = [];
          const runSelect = () => {
            const execute = async () => {
              const id = eqFilters.find((f) => f.column === 'id')?.value;
              const expectedUpdatedAt = eqFilters.find((f) => f.column === 'updated_at')?.value;
              const expectedStatus = eqFilters.find((f) => f.column === 'status')?.value;
              updates.push({ table, id, patch, eqFilters: [...eqFilters] });
              if (opts.pmMissingCol && 'completed_by_operator_ids' in patch) {
                return { data: null, error: { message: 'column "completed_by_operator_ids" does not exist' } as Err };
              }
              if (opts.updateError) {
                return { data: null, error: { message: 'update denied' } as Err };
              }
              const existing = id ? rows.get(id) : undefined;
              if (expectedUpdatedAt !== undefined && existing?.updated_at !== expectedUpdatedAt) {
                return { data: null, error: null as Err };
              }
              if (expectedStatus !== undefined && existing?.status !== expectedStatus) {
                return { data: null, error: null as Err };
              }
              const updated = {
                ...(existing ?? {}),
                ...patch,
                id,
                ...(expectedUpdatedAt !== undefined ? { updated_at: `${expectedUpdatedAt}-bumped` } : {}),
              };
              if (id) rows.set(id, updated);
              if (failNextUpdate) {
                failNextUpdate = false;
                // the update landed and bumped updated_at/status, but the response was lost
                return { data: null, error: { message: 'network' } as Err };
              }
              return { data: updated, error: null as Err };
            };
            return { single: execute, maybeSingle: execute };
          };
          const builder = {
            eq(column: string, value?: string) {
              eqFilters.push({ column, value });
              return builder;
            },
            then(resolve: (v: unknown) => void) {
              assert.ok(eqFilters.some(f => f.column === 'status' && f.value === 'planned'));
              return builder.neq().then(resolve);
            },
            neq: async () => {
              const id = eqFilters.find((f) => f.column === 'id')?.value;
              pm.push({ table, id, patch });
              return { error: opts.pmError ? ({ message: 'pm failed' } as Err) : null };
            },
            select: runSelect,
          };
          return builder;
        },
      };
    },
  };
  return { sb: sb as never, rows, pm, updates, insertCount: () => insertCalls };
}

const okUpload: PhotoUploader = async (_sb, org, _d, o) => ({
  url: `/api/activities/photo?path=${org}/2026-11-20/${o.fileStem}.webp`,
  storagePath: `${org}/2026-11-20/${o.fileStem}.webp`,
});

const payload = () => ({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', organization_id: 'org1', notes: 'x', photo_urls: [] as string[] });

describe('offline activity sync is idempotent', () => {
  it('a retry after a lost response does not create a duplicate row', async () => {
    const f = fakeSb({ insertFailsOnce: true });
    await assert.rejects(() => syncQueuedActivity(f.sb, 'q-1', payload(), okUpload), /network/);
    const row = await syncQueuedActivity(f.sb, 'q-1', payload(), okUpload);
    assert.equal(f.rows.size, 1);
    assert.equal(row.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  });

  it('leaves a changed or cleared PM link untouched when replaying an old selection', async () => {
    for (const saved of [null, 't17']) {
      const f = fakeSb();
      f.rows.set(payload().id, { ...payload(), pm_task_id: saved });
      await assert.rejects(() => syncQueuedActivity(f.sb, 'retry', {
        ...payload(), pm_task_id: 't24', activity_date: '2026-12-17',
      }, okUpload), /different PM link/);
      assert.equal(f.pm.length, 0);
    }
  });

  it('generates an id when a legacy queued item has none', async () => {
    const f = fakeSb();
    const { id: _drop, ...legacy } = payload();
    const row = await syncQueuedActivity(f.sb, 'q-2', legacy, okUpload);
    assert.match(String(row.id), /^[0-9a-f-]{36}$/);
  });

  it('uses deterministic photo names so retries do not orphan files', async () => {
    const f = fakeSb();
    const p = { ...payload(), photo_urls: ['data:image/webp;base64,AAA', 'https://x/y.jpg', 'data:image/png;base64,BBB'] };
    const row = await syncQueuedActivity(f.sb, 'q-3', p, okUpload);
    assert.deepEqual(row.photo_storage_paths, ['org1/2026-11-20/q-3-1.webp', 'org1/2026-11-20/q-3-3.webp']);
    assert.equal((row.photo_urls as string[])[1], 'https://x/y.jpg');
  });

  it('keeps the item queued (throws) instead of storing base64 when a photo cannot upload', async () => {
    const f = fakeSb();
    const bad: PhotoUploader = async () => {
      throw new Error('Photo upload failed');
    };
    const p = { ...payload(), photo_urls: ['data:image/webp;base64,AAA'] };
    await assert.rejects(() => syncQueuedActivity(f.sb, 'q-4', p, bad), /Photo upload failed/);
    assert.equal(f.rows.size, 0);
  });

  it('a failing task update surfaces, and the retry still does not duplicate the activity', async () => {
    const f = fakeSb({ pmError: true });
    const p = { ...payload(), pm_task_id: 't1', activity_date: '2026-11-20' };
    await assert.rejects(() => syncQueuedActivity(f.sb, 'q-5', p, okUpload), /pm failed/);
    await assert.rejects(() => syncQueuedActivity(f.sb, 'q-5', p, okUpload), /pm failed/);
    assert.equal(f.rows.size, 1);
  });

  it('writes lead and crew operators into completed_by_operator_ids when syncing a linked PM activity', async () => {
    const f = fakeSb();
    const p = {
      ...payload(),
      pm_task_id: 'pm-sub-1',
      activity_date: '2026-11-20',
      lead_operator_id: 'op-sub',
      crew_operator_ids: ['op-helper', 'op-sub'],
    };
    await syncQueuedActivity(f.sb, 'q-6', p, okUpload);
    assert.equal(f.pm.length, 1);
    assert.deepEqual(f.pm[0].patch, {
      status: 'done',
      completed_at: '2026-11-20',
      remarks: 'x',
      completed_by_operator_ids: ['op-sub', 'op-helper'],
    });
  });

  it('preserves the selected Dec 24 task when Dec 17 work is synced', async () => {
    const f = fakeSb({
      pmTasks: [
        { id: 't17', title: 'Genset Monitoring', activity_type: 'GENSET', locations: ['Pavia Plant'], scheduled_date: '2026-12-17', status: 'planned' },
        { id: 't24', title: 'Genset Monitoring', activity_type: 'GENSET', locations: ['Pavia Plant'], scheduled_date: '2026-12-24', status: 'planned' },
      ],
    });
    const p = {
      ...payload(),
      pm_task_id: 't24',
      activity_type: 'genset_monitoring',
      activity_date: '2026-12-17',
      site_or_well: 'Pavia Plant · Genset',
      lead_operator_id: 'ghelson',
      crew_operator_ids: ['rheynante'],
    };
    const row = await syncQueuedActivity(f.sb, 'q-pm-redirect', p, okUpload);
    assert.equal(row.pm_task_id, 't24');
    assert.equal(f.pm.length, 1);
    assert.equal(f.pm[0].id, 't24');
    assert.equal(f.pm[0].patch.completed_at, '2026-12-17');
  });

  it('updates an existing activity when editingId is set, strips immutable/linked fields, and skips PM/JO side effects', async () => {
    const f = fakeSb();
    f.rows.set('act-existing-1', {
      id: 'act-existing-1',
      organization_id: 'org1',
      logged_by: 'user-orig',
      is_sample: false,
      notes: 'before',
    });
    const p = {
      ...payload(),
      created_at: '2020-01-01T00:00:00Z',
      activity_date: '2026-10-01',
      pm_task_id: 'pm-1',
      job_order_id: 'jo-1',
      tat_justification: 'Awaited parts',
      is_sample: true,
      notes: 'after edit',
      photo_urls: ['data:image/webp;base64,AAA'],
    };
    const row = await syncQueuedActivity(f.sb, 'q-edit-1', p, okUpload, 'act-existing-1');
    assert.equal(f.insertCount(), 0);
    assert.equal(f.pm.length, 0);
    assert.equal(row.id, 'act-existing-1');
    assert.equal(row.notes, 'after edit');
    assert.equal(f.updates.length, 1);
    const patch = f.updates[0].patch;
    for (const stripped of ['id', 'organization_id', 'logged_by', 'created_at', 'activity_date', 'is_sample', 'pm_task_id', 'job_order_id', 'tat_justification']) {
      assert.equal(stripped in patch, false, `Expected ${stripped} to be stripped from update patch`);
    }

    const failSb = fakeSb({ updateError: true });
    await assert.rejects(() => syncQueuedActivity(failSb.sb, 'q-edit-2', p, okUpload, 'act-existing-1'), /update denied/);
  });

  it('enforces optimistic concurrency on activity edits when expectedUpdatedAt is provided', async () => {
    const f = fakeSb();
    f.rows.set('act-oc-1', {
      id: 'act-oc-1',
      organization_id: 'org1',
      logged_by: 'user-1',
      notes: 'before',
      updated_at: '2026-11-25T08:00:00Z',
    });

    const updated = await syncQueuedActivity(
      f.sb,
      'q-oc-1',
      { ...payload(), notes: 'offline edit' },
      okUpload,
      'act-oc-1',
      '2026-11-25T08:00:00Z',
    );
    assert.equal(updated.notes, 'offline edit');
    assert.deepEqual(f.updates[0].eqFilters, [
      { column: 'id', value: 'act-oc-1' },
      { column: 'updated_at', value: '2026-11-25T08:00:00Z' },
    ]);

    const conflictSb = fakeSb();
    conflictSb.rows.set('act-oc-2', {
      id: 'act-oc-2',
      organization_id: 'org1',
      logged_by: 'user-1',
      notes: 'newer server version',
      updated_at: '2026-11-25T09:00:00Z',
    });
    await assert.rejects(
      () =>
        syncQueuedActivity(
          conflictSb.sb,
          'q-oc-2',
          { ...payload(), notes: 'stale offline edit' },
          okUpload,
          'act-oc-2',
          '2026-11-25T08:00:00Z',
        ),
      /Conflict: this record was updated by someone else while you were offline/,
    );
    assert.equal(conflictSb.rows.get('act-oc-2')?.notes, 'newer server version');

    const errSb = fakeSb({ updateError: true });
    await assert.rejects(
      () => syncQueuedActivity(errSb.sb, 'q-oc-3', payload(), okUpload, 'act-oc-2', '2026-11-25T08:00:00Z'),
      /update denied/,
    );
  });

  it('strips tat_justification from daily_activities insert and forwards it to job_orders', async () => {
    const f = fakeSb();
    const p = {
      ...payload(),
      job_order_id: 'jo-99',
      tat_justification: '  Awaited customer access  ',
    };
    const row = await syncQueuedActivity(f.sb, 'q-tat-1', p, okUpload);
    assert.equal('tat_justification' in row, false);
    const joUpdate = f.pm.find((x) => x.table === 'job_orders');
    assert.ok(joUpdate);
    assert.equal((joUpdate.patch as Record<string, unknown>).status, 'submitted');
    assert.equal((joUpdate.patch as Record<string, unknown>).tat_justification, 'Awaited customer access');
  });
});

describe('offline accomplishment report sync is idempotent', () => {
  const reportPayload = () => ({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    organization_id: 'org1',
    report_date: '2026-11-20',
    status: 'submitted',
    entries: [{ activity: 'Flush line' }],
  });

  it('recovers cleanly on 23505 retry after a lost insert response without duplicating', async () => {
    const f = fakeSb({ insertFailsOnce: true });
    await assert.rejects(() => syncQueuedReport(f.sb, null, reportPayload()), /network/);
    const row = await syncQueuedReport(f.sb, null, reportPayload());
    assert.equal(f.rows.size, 1);
    assert.equal(row.id, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  });

  it('generates a client UUID when a legacy queued report has no id', async () => {
    const f = fakeSb();
    const { id: _drop, ...legacy } = reportPayload();
    const row = await syncQueuedReport(f.sb, null, legacy);
    assert.match(String(row.id), /^[0-9a-f-]{36}$/);
  });

  it('updates an existing report when editingId is set and throws on RLS failure', async () => {
    const f = fakeSb();
    const row = await syncQueuedReport(f.sb, 'rep-existing-1', reportPayload());
    assert.equal(row.id, 'rep-existing-1');
    assert.equal(row.status, 'submitted');

    const failSb = fakeSb({ updateError: true });
    await assert.rejects(() => syncQueuedReport(failSb.sb, 'rep-existing-1', reportPayload()), /update denied/);
  });

  it('enforces optimistic concurrency on report edits when expectedUpdatedAt is provided', async () => {
    const f = fakeSb();
    f.rows.set('rep-oc-1', {
      id: 'rep-oc-1',
      organization_id: 'org1',
      status: 'draft',
      updated_at: '2026-11-25T08:00:00Z',
    });

    const updated = await syncQueuedReport(f.sb, 'rep-oc-1', reportPayload(), '2026-11-25T08:00:00Z');
    assert.equal(updated.status, 'submitted');
    assert.deepEqual(f.updates[0].eqFilters, [
      { column: 'id', value: 'rep-oc-1' },
      { column: 'updated_at', value: '2026-11-25T08:00:00Z' },
    ]);

    const conflictSb = fakeSb();
    conflictSb.rows.set('rep-oc-2', {
      id: 'rep-oc-2',
      organization_id: 'org1',
      status: 'checked',
      updated_at: '2026-11-25T09:00:00Z',
    });
    await assert.rejects(
      () => syncQueuedReport(conflictSb.sb, 'rep-oc-2', reportPayload(), '2026-11-25T08:00:00Z'),
      /Conflict: this record was updated by someone else while you were offline/,
    );
    assert.equal(conflictSb.rows.get('rep-oc-2')?.status, 'checked');

    const errSb = fakeSb({ updateError: true });
    await assert.rejects(
      () => syncQueuedReport(errSb.sb, 'rep-oc-2', reportPayload(), '2026-11-25T08:00:00Z'),
      /update denied/,
    );
  });
});

describe('offline queue user ownership scoping and descriptions', () => {
  it('isolates queued items by ownerUserId and payload fallback (fail-closed when userId is set)', () => {
    assert.equal(isOwnedByUser({ ownerUserId: 'user-a' }, 'user-a'), true);
    assert.equal(isOwnedByUser({ ownerUserId: 'user-a' }, 'user-b'), false);
    assert.equal(isOwnedByUser({ payload: { logged_by: 'user-a' } }, 'user-a'), true);
    assert.equal(isOwnedByUser({ payload: { logged_by: 'user-a' } }, 'user-b'), false);
    assert.equal(isOwnedByUser({ payload: { submitted_by: 'user-a' } }, 'user-b'), false);
    assert.equal(isOwnedByUser({ payload: {} }, 'user-b'), false);
    assert.equal(isOwnedByUser({ ownerUserId: '' }, 'user-b'), false);
    assert.equal(isOwnedByUser({ ownerUserId: '   ', payload: {} }, 'user-b'), false);
    assert.equal(isOwnedByUser({ ownerUserId: 'user-a' }, undefined), true);
    assert.equal(isOwnedByUser({ payload: {} }, ''), true);
  });

  it('formats readable queue summaries for activities and reports', () => {
    const legacyAct = describeQueuedActivity({
      activity_type: 'pump_monitoring',
      activity_date: '2026-11-20',
      sub_site: 'Pavia PS1',
      notes: 'Checked pressure',
    });
    assert.equal(legacyAct.title, 'Pump Monitoring');
    assert.equal(legacyAct.subtitle, '2026-11-20 · Pavia PS1 · Checked pressure');

    const modernAct = describeQueuedActivity(
      {
        activity_type: 'pump_monitoring',
        activity_date: '2026-11-20',
        site_or_well: 'Well 2',
        block_lot: 'Block 4 Lot 12',
        notes: 'Checked pressure',
      },
      'act-123',
    );
    assert.equal(modernAct.title, 'Pump Monitoring (Update)');
    assert.equal(modernAct.subtitle, '2026-11-20 · Well 2 · Block 4 Lot 12 · Checked pressure');

    const rep = describeQueuedReport(
      { report_date: '2026-11-20', status: 'submitted', entries: [{}, {}] },
      null,
    );
    assert.equal(rep.title, 'Shift Report (Submit)');
    assert.equal(rep.subtitle, '2026-11-20 · 2 rows · Pending send to head');
  });

  it('preserves client created_at and closes linked job_orders using completed_at instead of sync time', async () => {
    const f = fakeSb();
    const row = await syncQueuedActivity(
      f.sb,
      'q-ts-1',
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        organization_id: 'org1',
        activity_date: '2026-11-26',
        activity_type: 'leak_repair',
        created_at: '2026-11-26T04:10:00.000Z',
        completed_at: '2026-11-26T04:05:00.000Z',
        job_order_id: 'jo-offline-1',
      },
      async (_sb, _org, url) => ({ url, storagePath: null }),
    );
    assert.equal(row.created_at, '2026-11-26T04:10:00.000Z');
    const joUpdate = f.pm.find((u) => u.table === 'job_orders');
    assert.ok(joUpdate, 'expected linked job_orders update');
    assert.equal((joUpdate.patch as { completed_at?: string }).completed_at, '2026-11-26T04:05:00.000Z');
  });

  it('extracts offline-blob:// IDs and uploads native Blob refs with deterministic stems on sync', async () => {
    assert.equal(extractOfflineBlobId(`${OFFLINE_BLOB_PREFIX}blob-abc-123`), 'blob-abc-123');
    assert.equal(extractOfflineBlobId('data:image/webp;base64,AAA'), null);

    const f = fakeSb();
    const seenStems: string[] = [];
    const seenRaw: string[] = [];
    const row = await syncQueuedActivity(
      f.sb,
      'q-blob-7',
      {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        organization_id: 'org1',
        activity_date: '2026-11-27',
        activity_type: 'leak_repair',
        photo_urls: [`${OFFLINE_BLOB_PREFIX}blob-abc-123`],
        photo_storage_paths: [],
      },
      async (_sb, orgId, raw, opts) => {
        seenStems.push(opts.fileStem);
        seenRaw.push(raw);
        const path = `${orgId}/2026-11-27/${opts.fileStem}.webp`;
        return { url: `/api/activities/photo?path=${encodeURIComponent(path)}`, storagePath: path };
      },
    );

    assert.deepEqual(seenStems, ['q-blob-7-1']);
    assert.deepEqual(seenRaw, [`${OFFLINE_BLOB_PREFIX}blob-abc-123`]);
    assert.deepEqual(row.photo_storage_paths, ['org1/2026-11-27/q-blob-7-1.webp']);
    assert.deepEqual(row.photo_urls, ['/api/activities/photo?path=org1%2F2026-11-27%2Fq-blob-7-1.webp']);
  });
});

describe('offline PM task, shift handover, and job order mutations', () => {
  it('syncs queued PM task status with expected-status conflict protection and surfaces missing completed_by_operator_ids loudly', async () => {
    const f = fakeSb();
    f.rows.set('pm-1', { id: 'pm-1', status: 'planned' });

    const doneRes = await syncQueuedPmTaskStatus(
      f.sb,
      'pm-1',
      { taskTitle: 'Flush Line', status: 'done', completed_at: '2026-11-27', completed_by_operator_ids: ['op-1'], remarks: 'Done' },
      'planned',
    );
    assert.equal(doneRes.status, 'done');

    await assert.rejects(
      () => syncQueuedPmTaskStatus(f.sb, 'pm-1', { status: 'done' }, 'planned'),
      /Conflict: this record was updated by someone else while you were offline/,
    );

    const legacySb = fakeSb({ pmMissingCol: true });
    legacySb.rows.set('pm-2', { id: 'pm-2', status: 'done' });
    await assert.rejects(
      () =>
        syncQueuedPmTaskStatus(
          legacySb.sb,
          'pm-2',
          { status: 'planned', completed_at: null, completed_by_operator_ids: [] },
          'done',
        ),
      /completed_by_operator_ids/,
    );
  });

  it('syncs queued shift handovers idempotently on 23505 retry', async () => {
    const f = fakeSb({ insertFailsOnce: true });
    const payload = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      organization_id: 'org1',
      handover_date: '2026-11-27',
      plant_status: 'watch',
      summary: 'Low tank level on Well 4',
    };
    await assert.rejects(() => syncQueuedShiftHandover(f.sb, payload), /network/);
    const row = await syncQueuedShiftHandover(f.sb, payload);
    assert.equal(f.rows.size, 1);
    assert.equal(row.id, payload.id);
    assert.equal(row.summary, 'Low tank level on Well 4');
  });

  it('syncs queued job order updates with optimistic concurrency check on updated_at', async () => {
    const f = fakeSb();
    f.rows.set('jo-1', { id: 'jo-1', status: 'in_progress', updated_at: '2026-11-27T01:00:00Z' });

    const ok = await syncQueuedJobOrderStatus(
      f.sb,
      'jo-1',
      { joNumber: 'JO-2026-001', status: 'completed', completed_at: '2026-11-27T02:00:00Z' },
      '2026-11-27T01:00:00Z',
    );
    assert.equal(ok.status, 'completed');

    await assert.rejects(
      () => syncQueuedJobOrderStatus(f.sb, 'jo-1', { status: 'completed' }, '2026-11-26T00:00:00Z'),
      /Conflict: this record was updated by someone else while you were offline/,
    );
    await assert.rejects(
      () => syncQueuedJobOrderStatus(f.sb, 'jo-1', { status: 'in_progress', completed_at: null }, '2026-11-27T01:00:00Z'),
      /Conflict: this record was updated by someone else while you were offline/,
    );
  });

  it('formats readable queue descriptions for PM tasks, handovers, and job orders', () => {
    assert.deepEqual(
      describeQueuedMutation('pm_task_status', { taskTitle: 'Backwash', status: 'done', completed_at: '2026-11-27' }),
      { title: 'PM Task (Mark Done)', subtitle: 'Backwash · 2026-11-27' },
    );
    assert.deepEqual(
      describeQueuedMutation('shift_handover', { handover_date: '2026-11-27', plant_status: 'normal', summary: 'All pumps OK' }),
      { title: 'Shift Handover', subtitle: '2026-11-27 · normal · All pumps OK' },
    );
    assert.deepEqual(
      describeQueuedMutation('job_order_status', { joNumber: 'JO-102', status: 'completed', tat_justification: 'Road closure' }),
      { title: 'Job Order (JO-102)', subtitle: 'completed · Road closure' },
    );
  });

  it('does not raise false conflicts when retrying updates after a lost response across activities, reports, job orders, and PM tasks', async () => {
    // 1. Activity edit retry after lost response
    const actSb = fakeSb({ updateFailsOnce: true });
    actSb.rows.set('act-retry-1', {
      id: 'act-retry-1',
      organization_id: 'org1',
      notes: 'before',
      details: { a: 1, b: 2 },
      photo_urls: [],
      updated_at: '2026-11-28T08:00:00Z',
    });
    const actEditPayload = {
      organization_id: 'org1',
      notes: 'retry note',
      details: { b: 2, a: 1 },
      photo_urls: [] as string[],
    };
    await assert.rejects(
      () => syncQueuedActivity(actSb.sb, 'q-r-1', actEditPayload, okUpload, 'act-retry-1', '2026-11-28T08:00:00Z'),
      /network/,
    );
    const actRetried = await syncQueuedActivity(actSb.sb, 'q-r-1', actEditPayload, okUpload, 'act-retry-1', '2026-11-28T08:00:00Z');
    assert.equal(actRetried.notes, 'retry note');

    // 2. Report edit retry after lost response (including timestamp format normalization)
    const repSb = fakeSb({ updateFailsOnce: true });
    repSb.rows.set('rep-retry-1', {
      id: 'rep-retry-1',
      organization_id: 'org1',
      status: 'draft',
      submitted_at: null,
      entries: [],
      updated_at: '2026-11-28T08:00:00Z',
    });
    const repEditPayload = {
      organization_id: 'org1',
      report_date: '2026-11-28',
      status: 'submitted',
      submitted_at: '2026-11-28T09:15:00.000Z',
      entries: [{ remark: 'All pumps checked' }],
    };
    await assert.rejects(
      () => syncQueuedReport(repSb.sb, 'rep-retry-1', repEditPayload, '2026-11-28T08:00:00Z'),
      /network/,
    );
    // Simulate Postgres returning +00:00 without .000Z
    const storedRep = repSb.rows.get('rep-retry-1')!;
    repSb.rows.set('rep-retry-1', { ...storedRep, submitted_at: '2026-11-28T09:15:00+00:00' });
    const repRetried = await syncQueuedReport(repSb.sb, 'rep-retry-1', repEditPayload, '2026-11-28T08:00:00Z');
    assert.equal(repRetried.status, 'submitted');

    // 3. Job Order retry after lost response
    const joSb = fakeSb({ updateFailsOnce: true });
    joSb.rows.set('jo-retry-1', {
      id: 'jo-retry-1',
      status: 'in_progress',
      completed_at: null,
      updated_at: '2026-11-28T08:00:00Z',
    });
    const joPatch = { joNumber: 'JO-2026-010', status: 'completed', completed_at: '2026-11-28T10:00:00.000Z' };
    await assert.rejects(
      () => syncQueuedJobOrderStatus(joSb.sb, 'jo-retry-1', joPatch, '2026-11-28T08:00:00Z'),
      /network/,
    );
    const joRetried = await syncQueuedJobOrderStatus(joSb.sb, 'jo-retry-1', joPatch, '2026-11-28T08:00:00Z');
    assert.equal(joRetried.status, 'completed');

    // 4. PM Task retry after lost response vs different caller conflict
    const pmSb = fakeSb({ updateFailsOnce: true });
    pmSb.rows.set('pm-retry-1', { id: 'pm-retry-1', status: 'planned' });
    const pmPatch = {
      taskTitle: 'Pump Check',
      status: 'done',
      completed_at: '2026-11-28',
      completed_by_operator_ids: ['op-1'],
      remarks: 'Checked OK',
    };
    await assert.rejects(
      () => syncQueuedPmTaskStatus(pmSb.sb, 'pm-retry-1', pmPatch, 'planned'),
      /network/,
    );
    const pmRetried = await syncQueuedPmTaskStatus(pmSb.sb, 'pm-retry-1', pmPatch, 'planned');
    assert.equal(pmRetried.status, 'done');

    await assert.rejects(
      () =>
        syncQueuedPmTaskStatus(
          pmSb.sb,
          'pm-retry-1',
          { status: 'done', completed_at: '2026-11-28', completed_by_operator_ids: ['op-other'], remarks: 'Someone else' },
          'planned',
        ),
      /Conflict: this record was updated by someone else while you were offline/,
    );
  });

  it('rowAlreadyMatchesPatch ignores updated_at/undefined and compares nested objects cleanly', () => {
    assert.equal(
      rowAlreadyMatchesPatch(
        { id: '1', notes: 'ok', details: { a: 1, b: [1, 2] }, updated_at: '2026-11-29T00:00:00Z' },
        { notes: 'ok', details: { b: [1, 2], a: 1 }, updated_at: '2026-11-28T00:00:00Z', optionalField: undefined },
      ),
      true,
    );
    assert.equal(rowAlreadyMatchesPatch({ id: '1', notes: 'server' }, { notes: 'client' }), false);
    assert.equal(rowAlreadyMatchesPatch({ id: '1' }, {}), false);
  });

  it('formats sign-out warnings when queued items and/or saved form drafts exist', () => {
    assert.equal(describeSignOutOfflineWarning({ queued: 0, drafts: 0 }), '');
    assert.match(describeSignOutOfflineWarning({ queued: 2, drafts: 0 }), /2 queued offline items not yet uploaded/);
    assert.match(
      describeSignOutOfflineWarning({ queued: 0, drafts: 1 }),
      /1 saved form draft \(including attached photos\)/,
    );
    assert.match(
      describeSignOutOfflineWarning({ queued: 1, drafts: 3 }),
      /1 queued offline item not yet uploaded and 3 saved form drafts/,
    );
  });

  it('detects sync conflict errors via isSyncConflictError', () => {
    assert.equal(isSyncConflictError('Conflict: this record was updated by someone else while you were offline.'), true);
    assert.equal(isSyncConflictError('  conflict: version mismatch'), true);
    assert.equal(isSyncConflictError('Failed to fetch'), false);
    assert.equal(isSyncConflictError(null), false);
  });

  it('coalesces repeated offline edits for the same record without merging unrelated or handover items', () => {
    const acts = [
      { editingId: 'act-1', ownerUserId: 'u-1', payload: { notes: 'first' } },
      { editingId: null, ownerUserId: 'u-1', payload: { id: 'client-act-2', notes: 'insert' } },
    ];
    assert.equal(findCoalescableActivityIndex(acts, { editingId: 'act-1', ownerUserId: 'u-1' }), 0);
    assert.equal(findCoalescableActivityIndex(acts, { editingId: 'act-1', ownerUserId: 'u-2' }), -1);
    assert.equal(
      findCoalescableActivityIndex(acts, { editingId: null, ownerUserId: 'u-1', payload: { id: 'client-act-2' } }),
      1,
    );
    assert.equal(
      findCoalescableActivityIndex(acts, { editingId: null, ownerUserId: 'u-1', payload: { id: 'client-act-3' } }),
      -1,
    );

    const reps = [
      { editingId: 'rep-1', ownerUserId: 'u-1', payload: { report_date: '2026-12-01' } },
      { editingId: null, ownerUserId: 'u-1', payload: { report_date: '2026-12-02', operator_id: 'op-1' } },
    ];
    assert.equal(findCoalescableReportIndex(reps, { editingId: 'rep-1', ownerUserId: 'u-1' }), 0);
    assert.equal(
      findCoalescableReportIndex(reps, {
        editingId: null,
        ownerUserId: 'u-1',
        payload: { report_date: '2026-12-02', operator_id: 'op-1' },
      }),
      1,
    );
    assert.equal(
      findCoalescableReportIndex(reps, {
        editingId: null,
        ownerUserId: 'u-1',
        payload: { report_date: '2026-12-03', operator_id: 'op-1' },
      }),
      -1,
    );

    const muts = [
      { kind: 'pm_task_status' as const, targetId: 'pm-1', ownerUserId: 'u-1' },
      { kind: 'job_order_status' as const, targetId: 'jo-1', ownerUserId: 'u-1' },
      { kind: 'shift_handover' as const, targetId: 'sh-1', ownerUserId: 'u-1' },
    ];
    assert.equal(findCoalescableMutationIndex(muts, { kind: 'pm_task_status', targetId: 'pm-1', ownerUserId: 'u-1' }), 0);
    assert.equal(findCoalescableMutationIndex(muts, { kind: 'job_order_status', targetId: 'jo-1', ownerUserId: 'u-1' }), 1);
    assert.equal(findCoalescableMutationIndex(muts, { kind: 'shift_handover', targetId: 'sh-1', ownerUserId: 'u-1' }), -1);
  });

  it('describes and syncs queued pavia_daily_reading mutations idempotently with meter proof photo upload', async () => {
    const desc = describeQueuedMutation('pavia_daily_reading', {
      reading_date: '2026-12-03',
      power_meter_kwh: 145,
      intake_raw_m3: 2000,
    });
    assert.match(desc.title, /2026-12-03/);
    assert.match(desc.subtitle, /145/);

    const f = fakeSb();
    const row = await syncQueuedPaviaDailyReading(
      f.sb,
      'q-pavia-1',
      {
        organization_id: 'org1',
        reading_date: '2026-12-03',
        power_meter_kwh: 145,
        intake_raw_m3: 2000,
        meter_photo_urls: ['data:image/webp;base64,METER'],
        meter_photo_storage_paths: [],
      },
      okUpload,
    );
    assert.equal(row.reading_date, '2026-12-03');
    assert.deepEqual(row.meter_photo_storage_paths, ['org1/2026-11-20/pavia-meter-q-pavia-1-1.webp']);
    assert.equal(f.rows.size, 1);
  });
});

describe('offline queue durability: backoff, retry cap, age, and cross-tab lock', () => {
  it('computes exponential backoff capped at 5 minutes', () => {
    assert.equal(computeBackoffDelayMs(0), 0);
    assert.equal(computeBackoffDelayMs(1), 5_000);
    assert.equal(computeBackoffDelayMs(2), 10_000);
    assert.equal(computeBackoffDelayMs(3), 20_000);
    assert.equal(computeBackoffDelayMs(6), 160_000);
    assert.equal(computeBackoffDelayMs(7), 300_000);
    assert.equal(computeBackoffDelayMs(20), 300_000);
  });

  it('keeps conflicts out of bulk sync even at the retry cap', () => {
    const capped = { attempts: MAX_OFFLINE_SYNC_ATTEMPTS, lastError: 'Network error' };
    const conflict = { ...capped, lastError: 'Conflict: this record was updated by someone else while you were offline.' };
    assert.equal(shouldFlushItem(capped, false, 0), false);
    assert.equal(shouldFlushItem(capped, true, 0), true);
    assert.equal(shouldFlushItem(conflict, false, 0), false);
    assert.equal(shouldFlushItem(conflict, true, 0), false);
    assert.equal(shouldFlushItem({ ...conflict, attempts: 1 }, true, 0), false);
  });

  it('pauses auto-retry during backoff window and stops permanently at MAX_OFFLINE_SYNC_ATTEMPTS without deleting', () => {
    const t0 = Date.parse('2026-12-10T10:00:00.000Z');
    assert.equal(isItemReadyForAutoRetry({ attempts: 0, lastAttemptAt: null }, t0), true);
    assert.equal(isItemNeedsAttention({ attempts: 0 }), false);

    // Attempt 2 -> 10s backoff
    assert.equal(
      isItemReadyForAutoRetry({ attempts: 2, lastAttemptAt: '2026-12-10T09:59:55.000Z' }, t0),
      false,
    );
    assert.equal(
      isItemReadyForAutoRetry({ attempts: 2, lastAttemptAt: '2026-12-10T09:59:49.000Z' }, t0),
      true,
    );

    // Reached retry cap (8) -> needs attention & never auto-retried
    const poison = {
      attempts: MAX_OFFLINE_SYNC_ATTEMPTS,
      lastAttemptAt: '2026-12-10T08:00:00.000Z',
      lastError: 'RLS violation',
    };
    assert.equal(isItemNeedsAttention(poison), true);
    assert.equal(isItemReadyForAutoRetry(poison, t0), false);
  });

  it('finds oldest queuedAt and formats concise queue age labels', () => {
    const now = Date.parse('2026-12-10T12:00:00.000Z');
    const oldest = getOldestQueuedAt([
      { queuedAt: '2026-12-10T11:50:00.000Z' },
      { queuedAt: '2026-12-10T11:30:00.000Z' },
      { queuedAt: '2026-12-10T11:59:40.000Z' },
    ]);
    assert.equal(oldest, '2026-12-10T11:30:00.000Z');
    assert.equal(formatQueueAgeLabel('2026-12-10T11:59:40.000Z', now), 'just now');
    assert.equal(formatQueueAgeLabel('2026-12-10T11:46:00.000Z', now), '14m ago');
    assert.equal(formatQueueAgeLabel('2026-12-10T09:45:00.000Z', now), '2h 15m ago');
    assert.equal(formatQueueAgeLabel('2026-12-08T12:00:00.000Z', now), '2d ago');
  });

  it('withOutboxFlushLock prevents two concurrent tabs from duplicating photo uploads and row inserts', async () => {
    const held = new Set<string>();
    const fakeLocks = {
      async request<T>(
        name: string,
        _opts: { ifAvailable?: boolean },
        cb: (lock: unknown) => Promise<T> | T,
      ): Promise<T> {
        if (held.has(name)) return cb(null);
        held.add(name);
        try {
          return await cb({ name });
        } finally {
          held.delete(name);
        }
      },
    };

    const f = fakeSb();
    let photoUploads = 0;
    const countingUpload: PhotoUploader = async (sb, org, raw, opts) => {
      photoUploads += 1;
      await new Promise((r) => setTimeout(r, 15));
      return okUpload(sb, org, raw, opts);
    };

    const itemPayload = { ...payload(), photo_urls: ['data:image/webp;base64,PHOTO1'] };
    const runTabFlush = () =>
      withOutboxFlushLock(
        'bpwi-outbox-flush',
        async () => {
          const row = await syncQueuedActivity(f.sb, 'q-tab-1', itemPayload, countingUpload);
          return { ran: true, rowId: String(row.id) };
        },
        { ran: false, rowId: '' },
        fakeLocks,
      );

    const [tab1, tab2] = await Promise.all([runTabFlush(), runTabFlush()]);
    assert.equal([tab1.ran, tab2.ran].filter(Boolean).length, 1, 'exactly one tab should acquire the flush lock');
    assert.equal(photoUploads, 1, 'photo should upload exactly once across concurrent tabs');
    assert.equal(f.rows.size, 1, 'exactly one row should be inserted');
  });
});

