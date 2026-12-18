import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchPlannedPmTask,
  planPmSyncFromActivities,
  siteMatchesPmLocation,
  type PmMatchActivity,
  type PmMatchTask,
} from '../pm-activity-match.ts';
import { autoLinkPmForActivity, completePmTaskFromActivity, syncPmTasksFromActivityLogs } from '../pm-activity-sync-api.ts';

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

function fakeClient(opts: { tasks?: unknown[]; acts?: unknown[]; failPmUpdate?: boolean } = {}) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const state: Call = { table, patch: {}, filters: [] };
      const chain: Record<string, unknown> = {};
      const done = (data: unknown) => ({ data, error: null });
      const self = new Proxy(chain, {
        get(_t, prop: string) {
          if (prop === 'then') {
            const data = table === 'pm_tasks' ? opts.tasks ?? [] : opts.acts ?? [];
            const isUpdate = Object.keys(state.patch).length > 0;
            const result = isUpdate
              ? { data: null, error: table === 'pm_tasks' && opts.failPmUpdate ? { message: 'rls denied', code: '42501' } : null }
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
    assert.deepEqual(res, { completed: 1, failed: 0, firstError: null });
    assert.deepEqual(calls[0].patch.completed_by_operator_ids, ['op1', 'op2']);
  });

  it('auto-links a freshly saved standalone log and credits the supplied performers', async () => {
    const { client, calls } = fakeClient({ tasks: [task()] });
    const res = await autoLinkPmForActivity(client, { ...log({ status: 'submitted' }), lead_operator_id: 'op1', crew_operator_ids: [], notes: 'PMS done' }, undefined, ['op1', 'me']);
    assert.equal(res.linked?.id, 't1');
    assert.deepEqual(calls[0].patch, { status: 'done', completed_at: '2026-12-17', remarks: 'PMS done', completed_by_operator_ids: ['op1', 'me'] });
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
