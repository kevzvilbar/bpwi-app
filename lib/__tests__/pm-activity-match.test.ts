import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchPlannedPmTask,
  planPmSyncFromActivities,
  siteMatchesPmLocation,
  type PmMatchActivity,
  type PmMatchTask,
} from '../pm-activity-match.ts';
import {
  autoLinkPmForActivity,
  completePmTaskFromActivity,
  resolveLinkedPmForLogDate,
  resolveOfflinePmTaskId,
  syncPmTasksFromActivityLogs,
} from '../pm-activity-sync-api.ts';
import { scopePmPerformersForRole } from '../pm-credit.ts';

const task = (over: Partial<PmMatchTask> = {}): PmMatchTask => ({
  id: 't1',
  title: 'Genset Monitoring',
  activity_type: 'GENSET',
  locations: ['Pavia Plant'],
  scheduled_date: '2026-12-17',
  status: 'planned',
  ...over,
});

const log = (over: Partial<PmMatchActivity> = {}): PmMatchActivity => ({
  id: 'a1',
  activity_type: 'genset_monitoring',
  activity_date: '2026-12-17',
  site_or_well: 'Pavia Plant · Genset',
  pm_task_id: null,
  status: 'verified',
  is_sample: false,
  ...over,
});

describe('siteMatchesPmLocation', () => {
  it('matches the location itself and its sub-sites', () => {
    assert.equal(siteMatchesPmLocation('Pavia Plant', 'Pavia Plant'), true);
    assert.equal(siteMatchesPmLocation('pavia  plant', 'Pavia Plant · Genset'), true);
    assert.equal(siteMatchesPmLocation('BAR Well 3', 'BAR Well 3 - Pump House'), true);
    assert.equal(siteMatchesPmLocation('Pavia Plant · Genset', 'Pavia Plant'), true);
  });

  it('does not treat a longer name or another site as a match', () => {
    assert.equal(siteMatchesPmLocation('BAR Well 1', 'BAR Well 12'), false);
    assert.equal(siteMatchesPmLocation('Pavia Plant', 'Pavia Plantation'), false);
    assert.equal(siteMatchesPmLocation('Pavia Plant', 'Wakeboard Plant'), false);
    assert.equal(siteMatchesPmLocation('Pavia Plant', null), false);
  });
});

describe('matchPlannedPmTask', () => {
  it('links the Genset Monitoring log at "Pavia Plant · Genset" to the planned Pavia Plant PM task', () => {
    assert.equal(matchPlannedPmTask(log(), [task()])?.id, 't1');
  });

  it('needs the same activity type and a planned task', () => {
    assert.equal(matchPlannedPmTask(log({ activity_type: 'pump_monitoring' }), [task()]), null);
    assert.equal(matchPlannedPmTask(log(), [task({ status: 'done' })]), null);
    assert.equal(matchPlannedPmTask(log(), [task({ status: 'postponed' })]), null);
    assert.equal(matchPlannedPmTask(log({ site_or_well: 'BAR Well 3' }), [task()]), null);
  });

  it('accepts a PM task scheduled one day after or before the log, but nothing further away', () => {
    assert.equal(matchPlannedPmTask(log(), [task({ id: 'next', scheduled_date: '2026-12-18' })])?.id, 'next');
    assert.equal(matchPlannedPmTask(log(), [task({ id: 'prev', scheduled_date: '2026-12-16' })])?.id, 'prev');
    assert.equal(matchPlannedPmTask(log(), [task({ scheduled_date: '2026-12-19' })]), null);
    assert.equal(matchPlannedPmTask(log(), [task({ scheduled_date: '2026-12-15' })]), null);
    // across a month boundary
    assert.equal(matchPlannedPmTask(log({ activity_date: '2026-11-30' }), [task({ id: 'dec1', scheduled_date: '2026-12-01' })])?.id, 'dec1');
  });

  it('prefers the same day, then the next day, then the previous day', () => {
    const prev = task({ id: 'prev', scheduled_date: '2026-12-16' });
    const same = task({ id: 'same', scheduled_date: '2026-12-17' });
    const next = task({ id: 'next', scheduled_date: '2026-12-18' });
    assert.equal(matchPlannedPmTask(log(), [prev, next, same])?.id, 'same');
    assert.equal(matchPlannedPmTask(log(), [prev, next])?.id, 'next');
    assert.equal(matchPlannedPmTask(log(), [prev])?.id, 'prev');
    // the same-day task is already done, so the log completes the next planned one
    assert.equal(matchPlannedPmTask(log(), [task({ id: 'same', status: 'done' }), next])?.id, 'next');
  });

  it('can be limited to the log\'s own day', () => {
    const next = task({ id: 'next', scheduled_date: '2026-12-18' });
    assert.equal(matchPlannedPmTask(log(), [next], undefined, { allowAdjacentDays: false }), null);
    assert.equal(matchPlannedPmTask(log(), [task()], undefined, { allowAdjacentDays: false })?.id, 't1');
  });

  it('skips logs that are already linked, drafts and sample logs', () => {
    assert.equal(matchPlannedPmTask(log({ pm_task_id: 'other' }), [task()]), null);
    assert.equal(matchPlannedPmTask(log({ status: 'draft' }), [task()]), null);
    assert.equal(matchPlannedPmTask(log({ is_sample: true }), [task()]), null);
  });

  it('resolves custom PM titles to the activity type', () => {
    assert.equal(matchPlannedPmTask(log(), [task({ activity_type: 'CUSTOM', title: 'Genset PMS' })])?.id, 't1');
  });

  it('prefers the exact location when two tasks fit, and refuses to guess otherwise', () => {
    const plant = task({ id: 'plant', locations: ['Pavia Plant'] });
    const sub = task({ id: 'sub', locations: ['Pavia Plant · Genset'] });
    assert.equal(matchPlannedPmTask(log(), [plant, sub])?.id, 'sub');
    assert.equal(matchPlannedPmTask(log({ site_or_well: 'Pavia Plant' }), [plant, sub])?.id, 'plant');
    assert.equal(matchPlannedPmTask(log({ site_or_well: 'Pavia Plant · Pump' }), [plant, task({ id: 'p2' })]), null);
  });
});

describe('planPmSyncFromActivities', () => {
  it('uses each task and each log once', () => {
    const pairs = planPmSyncFromActivities([task()], [log({ id: 'a1' }), log({ id: 'a2' })]);
    assert.deepEqual(pairs.map((p) => [p.task.id, p.activity.id]), [['t1', 'a1']]);
  });

  it('lets only the first log of a type and site on a day reach the neighbouring day', () => {
    const next = task({ id: 'next', scheduled_date: '2026-12-18' });
    const pairs = planPmSyncFromActivities([next], [log({ id: 'a1' }), log({ id: 'a2' })]);
    assert.deepEqual(pairs.map((p) => [p.task.id, p.activity.id]), [['next', 'a1']]);
    const other = planPmSyncFromActivities([next], [log({ id: 'a1', site_or_well: 'Pavia Plant · Genset' }), log({ id: 'a2', site_or_well: 'Pavia Plant' })]);
    assert.equal(other.length, 1);
  });

  it('a log on the previous day completes a task scheduled on the sync day', () => {
    const pairs = planPmSyncFromActivities([task({ id: 'd18', scheduled_date: '2026-12-18' })], [log()]);
    assert.deepEqual(pairs.map((p) => [p.task.id, p.activity.id]), [['d18', 'a1']]);
  });

  it('pairs several days independently', () => {
    const pairs = planPmSyncFromActivities(
      [task({ id: 'd17' }), task({ id: 'd18', scheduled_date: '2026-12-18' })],
      [log({ id: 'b', activity_date: '2026-12-18' }), log({ id: 'a' })],
    );
    assert.deepEqual(pairs.map((p) => [p.task.id, p.activity.id]), [['d17', 'a'], ['d18', 'b']]);
  });
});

interface Call { table: string; patch: Record<string, unknown>; filters: string[] }

function fakeClient(
  opts: {
    tasks?: unknown[];
    acts?: unknown[];
    linkedActs?: unknown[];
    stale?: unknown[];
    own?: unknown;
    remainingLinked?: unknown[];
    failPmUpdate?: boolean;
    /** Rows a still-planned PM update touches; 0 simulates the task having been completed meanwhile. */
    pmUpdateRows?: number;
  } = {},
) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const state: Call = { table, patch: {}, filters: [] };
      const chain: Record<string, unknown> = {};
      const done = (data: unknown) => ({ data, error: null });
      const self = new Proxy(chain, {
        get(_t, prop: string) {
          if (prop === 'then') {
            const has = (prefix: string) => state.filters.some((f) => f.startsWith(prefix));
            const data = has('maybeSingle:')
              ? opts.own ?? null
              : table === 'pm_tasks'
                ? has('in:id,')
                  ? opts.stale ?? []
                  : opts.tasks ?? []
                : has('eq:pm_task_id,')
                  ? opts.remainingLinked ?? []
                  : has('not:')
                    ? opts.linkedActs ?? []
                    : opts.acts ?? [];
            const isUpdate = Object.keys(state.patch).length > 0;
            const touched = table === 'pm_tasks' ? opts.pmUpdateRows ?? 1 : 1;
            const result = isUpdate
              ? {
                  data: Array.from({ length: touched }, () => ({ id: 'row' })),
                  error: table === 'pm_tasks' && opts.failPmUpdate ? { message: 'rls denied', code: '42501' } : null,
                }
              : done(data);
            if (isUpdate) calls.push(state);
            return (resolve: (v: unknown) => void) => resolve(result);
          }
          if (prop === 'update') return (patch: Record<string, unknown>) => { state.patch = patch; return self; };
          return (...args: unknown[]) => { state.filters.push(`${prop}:${args.join(',')}`); return self; };
        },
      });
      return self;
    },
  };
  return { client: client as never, calls };
}

describe('PM sync API', () => {
  it('completes the task and links the log, crediting lead and crew', async () => {
    const { client, calls } = fakeClient();
    const res = await completePmTaskFromActivity(client, {
      task: task(),
      activity: log(),
      performerIds: ['op1', 'op2'],
      remarks: 'ok',
    });
    assert.equal(res.error, null);
    assert.equal(calls[0].table, 'pm_tasks');
    assert.deepEqual(calls[0].patch, { status: 'done', completed_at: '2026-12-17', remarks: 'ok', completed_by_operator_ids: ['op1', 'op2'] });
    assert.ok(calls[0].filters.includes('eq:status,planned'), 'only a still-planned task may be moved');
    assert.equal(calls[1].table, 'daily_activities');
    assert.deepEqual(calls[1].patch, { pm_task_id: 't1' });
  });

  it('does nothing when the task was completed meanwhile: no link, not counted as completed', async () => {
    const { client, calls } = fakeClient({ pmUpdateRows: 0 });
    const res = await completePmTaskFromActivity(client, { task: task(), activity: log(), performerIds: [], remarks: 'x' });
    assert.deepEqual(res, { error: null, completed: false });
    assert.equal(calls.filter((c) => c.table === 'daily_activities').length, 0);
  });

  it('does not link the log when the PM update is refused', async () => {
    const { client, calls } = fakeClient({ failPmUpdate: true });
    const res = await completePmTaskFromActivity(client, { task: task(), activity: log(), performerIds: [], remarks: 'x' });
    assert.equal(res.error, 'rls denied');
    assert.equal(calls.filter((c) => c.table === 'daily_activities').length, 0);
  });

  it('sync completes every matching planned task in range and reports the count', async () => {
    const { client, calls } = fakeClient({
      tasks: [task()],
      acts: [{ ...log(), lead_operator_id: 'op1', crew_operator_ids: ['op2'] }],
    });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-17' });
    assert.deepEqual(res, { completed: 1, relinked: 0, reopened: 0, failed: 0, firstError: null });
    assert.deepEqual(calls[0].patch.completed_by_operator_ids, ['op1', 'op2']);
  });

  it('sync skips a task someone else completed meanwhile instead of counting it', async () => {
    const { client, calls } = fakeClient({ tasks: [task()], acts: [{ ...log(), lead_operator_id: 'op1', crew_operator_ids: [] }], pmUpdateRows: 0 });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-17' });
    assert.deepEqual(res, { completed: 0, relinked: 0, reopened: 0, failed: 0, firstError: null });
    assert.equal(calls.filter((c) => c.table === 'daily_activities').length, 0);
  });

  it('auto-link reports nothing linked when the PM was completed meanwhile', async () => {
    const { client, calls } = fakeClient({ tasks: [task()], pmUpdateRows: 0 });
    const res = await autoLinkPmForActivity(client, { ...log({ status: 'submitted' }), lead_operator_id: 'op1', crew_operator_ids: [], notes: 'x' });
    assert.equal(res.linked, null);
    assert.equal(res.error, null);
    assert.equal(calls.filter((c) => c.table === 'daily_activities').length, 0);
  });

  it('auto-links a freshly saved standalone log and credits the supplied performers', async () => {
    const { client, calls } = fakeClient({ tasks: [task()] });
    const res = await autoLinkPmForActivity(client, { ...log({ status: 'submitted' }), lead_operator_id: 'op1', crew_operator_ids: [], notes: 'PMS done' }, undefined, ['op1', 'me']);
    assert.equal(res.linked?.id, 't1');
    assert.deepEqual(calls[0].patch, { status: 'done', completed_at: '2026-12-17', remarks: 'PMS done', completed_by_operator_ids: ['op1', 'me'] });
  });

  it('scopes operator-role auto-link performers to the closing operator plus originally assigned operators (028 RLS)', async () => {
    const assignedTask = task({ assigned_operator_ids: ['rheynante', 'exo', 'franz', 'ghelson'] });
    const { client, calls } = fakeClient({ tasks: [assignedTask] });
    const res = await autoLinkPmForActivity(
      client,
      { ...log({ status: 'submitted' }), lead_operator_id: 'ghelson', crew_operator_ids: ['jose', 'rheynante'], notes: 'Genset PMS' },
      undefined,
      ['ghelson', 'jose', 'rheynante'],
      { role: 'operator', operatorId: 'ghelson' },
    );
    assert.equal(res.linked?.id, 't1');
    assert.deepEqual(res.performerIds, ['ghelson', 'rheynante']);
    assert.deepEqual(calls[0].patch.completed_by_operator_ids, ['ghelson', 'rheynante']);
    // Admin/scheduler keeps full crew list including unassigned helper
    assert.deepEqual(
      scopePmPerformersForRole(['ghelson', 'jose', 'rheynante'], {
        role: 'admin',
        currentOperatorId: 'admin-op',
        assignedOperatorIds: ['rheynante', 'ghelson'],
      }),
      ['ghelson', 'jose', 'rheynante'],
    );
  });

  it('auto-link takes the next day\'s task, unless a repeat log already exists that day', async () => {
    const next = task({ id: 'next', scheduled_date: '2026-12-18' });
    const first = await autoLinkPmForActivity(fakeClient({ tasks: [next], acts: [] }).client, { ...log({ status: 'submitted' }), lead_operator_id: null, crew_operator_ids: [] });
    assert.equal(first.linked?.id, 'next');
    const repeat = await autoLinkPmForActivity(fakeClient({ tasks: [next], acts: [{ id: 'earlier' }] }).client, { ...log({ id: 'a2', status: 'submitted' }), lead_operator_id: null, crew_operator_ids: [] });
    assert.equal(repeat.linked, null);
  });

  it('auto-link does nothing when no planned task matches, and never throws', async () => {
    const none = await autoLinkPmForActivity(fakeClient({ tasks: [] }).client, { ...log(), lead_operator_id: null, crew_operator_ids: [] });
    assert.deepEqual(none, { linked: null, performerIds: [], error: null });
    const broken = await autoLinkPmForActivity({ from() { throw new Error('offline'); } } as never, log());
    assert.equal(broken.linked, null);
    assert.equal(broken.error, 'offline');
  });
});

describe('PM links to the wrong day', () => {
  const t17 = task({ id: 't17', scheduled_date: '2026-12-17' });
  const t24 = task({ id: 't24', scheduled_date: '2026-12-24' });
  const linkedTo = (id: string) => ({ ...log(), pm_task_id: id, lead_operator_id: 'op1', crew_operator_ids: [] });

  it('sync moves a Dec 17 log linked to the planned Dec 24 task onto the Dec 17 task and completes it', async () => {
    const { client, calls } = fakeClient({ tasks: [t17], linkedActs: [linkedTo('t24')], stale: [t24] });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-18' });
    assert.deepEqual(res, { completed: 1, relinked: 1, reopened: 0, failed: 0, firstError: null });
    assert.equal(calls[0].table, 'pm_tasks');
    assert.ok(calls[0].filters.includes('eq:id,t17'));
    assert.equal(calls[1].table, 'daily_activities');
    assert.deepEqual(calls[1].patch, { pm_task_id: 't17' });
    assert.ok(calls[1].filters.includes('eq:pm_task_id,t24'), 'only moves a link that still points at the wrong task');
  });

  it('sync repairs a Dec 17 log that already marked the Dec 24 task done: completes Dec 17, relinks log, and reopens Dec 24', async () => {
    const t24Done = task({ id: 't24', scheduled_date: '2026-12-24', status: 'done', completed_at: '2026-12-17' });
    const { client, calls } = fakeClient({ tasks: [t17], linkedActs: [linkedTo('t24')], stale: [t24Done] });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-18' });
    assert.deepEqual(res, { completed: 1, relinked: 1, reopened: 1, failed: 0, firstError: null });
    assert.equal(calls[0].table, 'pm_tasks');
    assert.ok(calls[0].filters.includes('eq:id,t17'));
    assert.equal(calls[0].patch.status, 'done');
    assert.equal(calls[1].table, 'daily_activities');
    assert.deepEqual(calls[1].patch, { pm_task_id: 't17' });
    assert.equal(calls[2].table, 'pm_tasks');
    assert.ok(calls[2].filters.includes('eq:id,t24'));
    assert.ok(calls[2].filters.includes('eq:status,done'));
    assert.ok(calls[2].filters.includes('eq:completed_at,2026-12-17'));
    assert.deepEqual(calls[2].patch, { status: 'planned', completed_at: null, remarks: null, completed_by_operator_ids: [] });
  });

  it('sync also reopens Dec 24 when a Dec 17 log had stamped completed_at as Dec 18 (legacy today bug)', async () => {
    const t24DoneNextDay = task({ id: 't24', scheduled_date: '2026-12-24', status: 'done', completed_at: '2026-12-18' });
    const { client, calls } = fakeClient({ tasks: [t17], linkedActs: [linkedTo('t24')], stale: [t24DoneNextDay] });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-18' });
    assert.deepEqual(res, { completed: 1, relinked: 1, reopened: 1, failed: 0, firstError: null });
    assert.ok(calls[2].filters.includes('eq:completed_at,2026-12-18'));
  });

  it('sync relinks and reopens Dec 24 even if Dec 17 was already marked done', async () => {
    const t17Done = task({ id: 't17', scheduled_date: '2026-12-17', status: 'done', completed_at: '2026-12-17' });
    const t24Done = task({ id: 't24', scheduled_date: '2026-12-24', status: 'done', completed_at: '2026-12-17' });
    const { client, calls } = fakeClient({ tasks: [t17Done], linkedActs: [linkedTo('t24')], stale: [t24Done] });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-18' });
    assert.deepEqual(res, { completed: 0, relinked: 1, reopened: 1, failed: 0, firstError: null });
    assert.equal(calls[0].table, 'daily_activities');
    assert.deepEqual(calls[0].patch, { pm_task_id: 't17' });
    assert.equal(calls[1].table, 'pm_tasks');
    assert.ok(calls[1].filters.includes('eq:id,t24'));
    assert.equal(calls[1].patch.status, 'planned');
  });

  it('sync does not reopen Dec 24 when it was completed on Dec 24 or another activity still points to it', async () => {
    const t24DoneProperly = task({ id: 't24', scheduled_date: '2026-12-24', status: 'done', completed_at: '2026-12-24' });
    const r1 = await syncPmTasksFromActivityLogs(
      () => fakeClient({ tasks: [t17], linkedActs: [linkedTo('t24')], stale: [t24DoneProperly] }).client,
      { from: '2026-12-01', to: '2026-12-18' },
    );
    assert.deepEqual(r1, { completed: 1, relinked: 1, reopened: 0, failed: 0, firstError: null });

    const t24DoneWrong = task({ id: 't24', scheduled_date: '2026-12-24', status: 'done', completed_at: '2026-12-17' });
    const r2 = await syncPmTasksFromActivityLogs(
      () => fakeClient({ tasks: [t17], linkedActs: [linkedTo('t24')], stale: [t24DoneWrong], remainingLinked: [{ id: 'other-act' }] }).client,
      { from: '2026-12-01', to: '2026-12-18' },
    );
    assert.deepEqual(r2, { completed: 1, relinked: 1, reopened: 0, failed: 0, firstError: null });
  });

  it('sync leaves a far-ahead link alone when no task is due within a day of the log', async () => {
    const { client, calls } = fakeClient({ tasks: [], linkedActs: [linkedTo('t24')], stale: [t24] });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-18' });
    assert.deepEqual(res, { completed: 0, relinked: 0, reopened: 0, failed: 0, firstError: null });
    assert.equal(calls.length, 0);
  });

  it('sync completes a linked task that is due on the log day but was never marked done', async () => {
    const { client, calls } = fakeClient({ tasks: [t17], linkedActs: [linkedTo('t17')], stale: [t17] });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-18' });
    assert.deepEqual(res, { completed: 1, relinked: 0, reopened: 0, failed: 0, firstError: null });
    assert.equal(calls.length, 1, 'should not redundantly update daily_activities when pm_task_id already matches');
    assert.ok(calls[0].filters.includes('eq:id,t17'));
  });

  const card: { id: string; title: string; activity_type: string; locations: string[]; asset: string; assigned_operator_ids?: string[] } = {
    id: 't24', title: 'Genset Monitoring', activity_type: 'GENSET', locations: ['Pavia Plant'], asset: 'Genset',
  };

  it('a log saved from the Dec 24 card on Dec 17 counts toward the Dec 17 task and keeps its assigned operators', async () => {
    const t17WithCrew = task({ id: 't17', scheduled_date: '2026-12-17', assigned_operator_ids: ['ghelson', 'rheynante'] });
    const { client } = fakeClient({ own: t24, tasks: [t17WithCrew] });
    const res = await resolveLinkedPmForLogDate(client, card, '2026-12-17', undefined, 'Pavia Plant · Genset');
    assert.equal(res.linked.id, 't17');
    assert.equal(res.linked.asset, 'Genset');
    assert.deepEqual(res.linked.assigned_operator_ids, ['ghelson', 'rheynante']);
    assert.match(res.note ?? '', /2026-12-17.*2026-12-24/);
  });

  it('resolveOfflinePmTaskId redirects a queued Dec 17 log from Dec 24 to Dec 17', async () => {
    const { client } = fakeClient({ own: t24, tasks: [t17] });
    const resolved = await resolveOfflinePmTaskId(client, {
      pmTaskId: 't24',
      activityDate: '2026-12-17',
      activityType: 'genset_monitoring',
      siteOrWell: 'Pavia Plant · Genset',
    });
    assert.equal(resolved.pmTaskId, 't17');
  });

  it('keeps the card\'s task when it is due within a day, is overdue, or nothing nearer is planned', async () => {
    assert.equal((await resolveLinkedPmForLogDate(fakeClient({ own: t17, tasks: [] }).client, { ...card, id: 't17' }, '2026-12-17')).linked.id, 't17');
    assert.equal((await resolveLinkedPmForLogDate(fakeClient({ own: task({ id: 'old', scheduled_date: '2026-12-10' }), tasks: [t17] }).client, { ...card, id: 'old' }, '2026-12-17')).linked.id, 'old');
    assert.equal((await resolveLinkedPmForLogDate(fakeClient({ own: t24, tasks: [] }).client, card, '2026-12-17')).linked.id, 't24');
    assert.equal((await resolveLinkedPmForLogDate({ from() { throw new Error('offline'); } } as never, card, '2026-12-17')).linked.id, 't24');
  });
});
