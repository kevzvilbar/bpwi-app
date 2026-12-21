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
  loadPmChoices,
  syncPmTasksFromActivityLogs,
} from '../pm-activity-sync-api.ts';
import { scopePmPerformersForRole } from '../pm-credit.ts';

const task = (over: Partial<PmMatchTask> = {}): PmMatchTask => ({
  id: 't1',
  title: 'Genset Monitoring',
  activity_type: 'GENSET',
  locations: ['Pavia Plant'], pm_task_locations: [{location_id:'plant'}],
  scheduled_date: '2026-12-17',
  status: 'planned',
  ...over,
});

const log = (over: Partial<PmMatchActivity> = {}): PmMatchActivity => ({
  id: 'a1',
  activity_type: 'genset_monitoring',
  activity_date: '2026-12-17',
  site_or_well: 'Pavia Plant · Genset', location_id:'plant',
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
    assert.equal(matchPlannedPmTask(log({ location_id:'bar3', site_or_well: 'BAR Well 3' }), [task()]), null);
  });

  it('requires a unique same-day site ID even if display names change', () => {
    for (const scheduled_date of ['2026-12-16','2026-12-18','2026-12-24']) {
      assert.equal(matchPlannedPmTask(log(),[task({scheduled_date})]),null);
    }
    assert.equal(matchPlannedPmTask(log({site_or_well:'Old name'}),[task()])?.id,'t1');
    assert.equal(matchPlannedPmTask(log({location_id:null}),[task()]),null);
    assert.equal(matchPlannedPmTask(log(),[task({pm_task_locations:[]})]),null);
    assert.equal(matchPlannedPmTask(log({status:'flagged'}),[task()]),null);
  });

  it('skips logs that are already linked, drafts and sample logs', () => {
    assert.equal(matchPlannedPmTask(log({ pm_task_id: 'other' }), [task()]), null);
    assert.equal(matchPlannedPmTask(log({ status: 'draft' }), [task()]), null);
    assert.equal(matchPlannedPmTask(log({ is_sample: true }), [task()]), null);
  });

  it('resolves custom PM titles to the activity type', () => {
    assert.equal(matchPlannedPmTask(log(), [task({ activity_type: 'CUSTOM', title: 'Genset PMS' })])?.id, 't1');
  });

  it('never breaks ties using the site name or the order of logs', () => {
    const second = task({id:'other',locations:['Pavia Plant · Genset']});
    assert.equal(matchPlannedPmTask(log(),[task(),second]),null);
    assert.deepEqual(planPmSyncFromActivities([task()],[log(),log({id:'another'})]),[]);
    assert.deepEqual(planPmSyncFromActivities([task(),second],[log()]),[]);
    const tomorrow = task({id:'tomorrow',scheduled_date:'2026-12-18'});
    assert.equal(planPmSyncFromActivities([task(),tomorrow],[log(),log({id:'b',activity_date:'2026-12-18'})]).length,2);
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
    async rpc(name: string, args: Record<string,unknown>) {
      assert.equal(name,'complete_matched_pm');
      assert.equal(args.p_site,'plant');
      calls.push({table:'pm_tasks',filters:[],patch:{status:'done',completed_at:args.p_day,
        remarks:args.p_remarks,completed_by_operator_ids:args.p_performers}});
      return {data:opts.pmUpdateRows!==0,error:null};
    },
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
    assert.deepEqual(res, { completed: 1, review: [], failed: 0, firstError: null });
    assert.deepEqual(calls[0].patch.completed_by_operator_ids, ['op1', 'op2']);
  });

  it('sync skips a task someone else completed meanwhile instead of counting it', async () => {
    const { client, calls } = fakeClient({ tasks: [task()], acts: [{ ...log(), lead_operator_id: 'op1', crew_operator_ids: [] }], pmUpdateRows: 0 });
    const res = await syncPmTasksFromActivityLogs(() => client, { from: '2026-12-01', to: '2026-12-17' });
    assert.deepEqual(res, { completed: 0, review: [], failed: 0, firstError: null });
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

  it('suggests adjacent work without closing it',async()=>{
    const next = task({scheduled_date:'2026-12-18'});
    const {client,calls}=fakeClient({tasks:[next]});
    assert.deepEqual(await loadPmChoices(()=>client,log()),[next]);
    assert.equal((await autoLinkPmForActivity(client,log())).linked,null);
    assert.equal(calls.length,0);
  });

  it('auto-link does nothing when no planned task matches, and never throws', async () => {
    const none = await autoLinkPmForActivity(fakeClient({ tasks: [] }).client, { ...log(), lead_operator_id: null, crew_operator_ids: [] });
    assert.deepEqual(none, { linked: null, performerIds: [], error: null });
    const broken = await autoLinkPmForActivity({ from() { throw new Error('offline'); } } as never, log());
    assert.equal(broken.linked, null);
    assert.equal(broken.error, 'offline');
  });
});

describe('Explicit links take precedence over sync',()=>{
  it('does not move a Dec 17 log from Dec 24 or reopen that task',async()=>{
    for (const status of ['planned','done'] as const) {
      const {client,calls}=fakeClient({tasks:[task(),task({id:'dec24',scheduled_date:'2026-12-24',status})],
        acts:[log({pm_task_id:'dec24'})]});
      const result=await syncPmTasksFromActivityLogs(()=>client,{from:'2026-12-01',to:'2026-12-31'});
      assert.equal(result.completed,0);
      assert.deepEqual(calls,[]);
    }
  });
  it('surfaces unresolved historical site IDs and duplicate matches for manual review',async()=>{
    const {client,calls}=fakeClient({tasks:[task(),task({id:'another'})],acts:[log(),log({id:'legacy',location_id:null})]});
    const result=await syncPmTasksFromActivityLogs(()=>client,{from:'2026-12-01',to:'2026-12-31'});
    assert.equal(result.review.length,2);
    assert.deepEqual(calls,[]);
  });
});
