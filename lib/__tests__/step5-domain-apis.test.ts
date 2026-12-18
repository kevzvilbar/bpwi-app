import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deleteDailyActivityRow,
  fetchActivityRevisions,
  fetchPumpFrequencyActivities,
  fetchSampleCleanupHealth,
  fetchWaterLossActivities,
  saveUserSignatureRpc,
  updateActivityPhotoHold,
  updateMobilePmTaskStatus,
  updateOrganizationBranding,
} from '../activity-ops-api.ts';
import {
  fetchCheckedAccomplishmentReportsForBulkPrint,
  fetchEmployeeAccomplishmentSources,
  fetchExistingScheduleAssignmentsForRange,
  fetchKpiDashboardData,
  fetchOperatorAdjacentAssignments,
  upsertScheduleAssignmentsBatch,
} from '../reporting-queries-api.ts';
import { updateOrgChartMetaRpc } from '../org-chart-api.ts';

interface RecordedCall {
  kind: 'from' | 'rpc';
  target: string;
  ops: Array<{ method: string; args: unknown[] }>;
}

function makeChainClient(
  resolver: (call: RecordedCall) => { data?: unknown; error?: { message: string; code?: string } | null },
) {
  const calls: RecordedCall[] = [];
  const client = {
    from(table: string) {
      const call: RecordedCall = { kind: 'from', target: table, ops: [] };
      calls.push(call);
      const chain: Record<string, unknown> = {};
      for (const method of [
        'select',
        'insert',
        'update',
        'delete',
        'upsert',
        'eq',
        'in',
        'gte',
        'lte',
        'or',
        'order',
        'limit',
        'range',
        'single',
      ]) {
        chain[method] = (...args: unknown[]) => {
          call.ops.push({ method, args });
          return chain;
        };
      }
      chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        try {
          const out = resolver(call);
          return Promise.resolve({ data: out.data ?? null, error: out.error ?? null }).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      };
      return chain;
    },
    rpc(fn: string, args?: Record<string, unknown>) {
      const call: RecordedCall = { kind: 'rpc', target: fn, ops: args ? [{ method: 'args', args: [args] }] : [] };
      calls.push(call);
      return Promise.resolve().then(() => {
        const out = resolver(call);
        return { data: out.data ?? null, error: out.error ?? null };
      });
    },
  };
  return { getClient: () => client as unknown as SupabaseClient, client, calls };
}

describe('lib/activity-ops-api', () => {
  it('fetches activity revisions ordered descending and swallows errors safely', async () => {
    const okMock = makeChainClient(() => ({
      data: [{ id: 'rev-1', revision_no: 2, previous_status: 'flagged', previous_review_note: null, previous_site_or_well: null, previous_notes: null, previous_details: {}, created_at: '2026-04-01T00:00:00Z' }],
    }));
    const rows = await fetchActivityRevisions(okMock.getClient, 'act-1');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].revision_no, 2);
    assert.equal(okMock.calls[0].target, 'daily_activity_revisions');

    const errMock = makeChainClient(() => ({ error: { message: 'boom' } }));
    assert.deepEqual(await fetchActivityRevisions(errMock.getClient, 'act-1'), []);
  });

  it('fetches sample cleanup health via RPC and returns null on missing RPC', async () => {
    const okMock = makeChainClient(() => ({
      data: { overdue_samples: 1, queued_photos: 2, oldest_queued_hours: 3, pg_cron_scheduled: true },
    }));
    const health = await fetchSampleCleanupHealth(okMock.getClient);
    assert.equal(health?.overdue_samples, 1);

    const errMock = makeChainClient(() => ({ error: { message: 'function not found' } }));
    assert.equal(await fetchSampleCleanupHealth(errMock.getClient), null);
  });

  it('saves user signature RPC and maps missing-schema error to friendly migration message', async () => {
    const okMock = makeChainClient(() => ({ data: null, error: null }));
    assert.deepEqual(await saveUserSignatureRpc(okMock.getClient, 'data:image/png;base64,AA'), { error: null });
    assert.equal(okMock.calls[0].target, 'save_my_signature');

    const missingMock = makeChainClient(() => ({
      error: { code: 'PGRST202', message: 'Could not find the function public.save_my_signature' },
    }));
    const res = await saveUserSignatureRpc(missingMock.getClient, null);
    assert.match(res.error ?? '', /migrations 058 and 059/i);
  });

  it('updates organization branding and reports errors', async () => {
    const okMock = makeChainClient(() => ({ error: null }));
    assert.deepEqual(await updateOrganizationBranding(okMock.getClient, 'org-1', 'Ops', 'BPWI'), { error: null });
    assert.equal(okMock.calls[0].target, 'organizations');
  });

  it('deletes daily activity rows and rejects 0-row deletes for reviewed logs', async () => {
    const deletedMock = makeChainClient(() => ({ data: [{ id: 'act-1' }] }));
    assert.deepEqual(await deleteDailyActivityRow(deletedMock.getClient, 'act-1'), { deleted: true, error: null });

    const blockedMock = makeChainClient(() => ({ data: [] }));
    const blocked = await deleteDailyActivityRow(blockedMock.getClient, 'act-1');
    assert.equal(blocked.deleted, false);
    assert.match(blocked.error ?? '', /reviewed logs cannot be deleted/i);
  });

  it('updates photo_hold flag and returns refreshed row', async () => {
    const mock = makeChainClient(() => ({
      data: { id: 'act-9', photo_hold: true },
    }));
    const res = await updateActivityPhotoHold(mock.getClient, 'act-9', true, 'user-1');
    assert.equal(res.error, null);
    assert.equal(res.data?.id, 'act-9');
  });

  it('surfaces pm_tasks completed_by_operator_ids errors loudly without silent retry', async () => {
    const mock = makeChainClient(() => ({
      error: { message: 'column "completed_by_operator_ids" of relation "pm_tasks" does not exist' },
    }));
    const res = await updateMobilePmTaskStatus(mock.getClient, 'pm-1', { status: 'completed' }, ['op-1']);
    assert.match(res.error ?? '', /completed_by_operator_ids/);
    assert.equal(mock.calls.length, 1);
  });

  it('fetches pump frequency activities and paginates water loss activities with is_sample=false', async () => {
    const pfMock = makeChainClient(() => ({
      data: [{ id: 'pf-1', site_or_well: 'Well 1', started_at: null, created_at: '2026-04-01T00:00:00Z', details: {} }],
    }));
    const pf = await fetchPumpFrequencyActivities(pfMock.getClient, '2026-03-01');
    assert.equal(pf.error, null);
    assert.equal(pf.data?.length, 1);

    let page = 0;
    const wlMock = makeChainClient(() => {
      page += 1;
      if (page === 1) {
        return { data: Array.from({ length: 1000 }, (_, i) => ({ id: `wl-${i}` })) };
      }
      return { data: [{ id: 'wl-last' }] };
    });
    const wl = await fetchWaterLossActivities(wlMock.getClient, '2026-01-01', '2026-03-31');
    assert.equal(wl.error, '');
    assert.equal(wl.data.length, 1001);
    assert.ok(
      wlMock.calls[0].ops.some((op) => op.method === 'eq' && op.args[0] === 'is_sample' && op.args[1] === false),
    );
  });
});

describe('lib/reporting-queries-api', () => {
  it('loads KPI dashboard data with wave2 fallback, missing gensets tolerance, and direct pm_tasks query', async () => {
    let gensetActCalls = 0;
    let pmCalls = 0;
    const mock = makeChainClient((call) => {
      if (call.target === 'gensets') {
        return { error: { code: '42P01', message: 'relation "public.gensets" does not exist' } };
      }
      if (call.target === 'pm_tasks') {
        pmCalls += 1;
        return {
          data: [
            {
              id: 'pm-1',
              scheduled_date: '2026-04-01',
              completed_at: null,
              status: 'pending',
              assigned_operator_ids: [],
              completed_by_operator_ids: [],
            },
          ],
        };
      }
      if (call.target === 'daily_activities') {
        const isGenset = call.ops.some((o) => o.method === 'in' && o.args[0] === 'activity_type');
        if (isGenset) {
          gensetActCalls += 1;
          if (gensetActCalls === 1) {
            return { error: { message: 'column daily_activities.genset_id does not exist' } };
          }
          return { data: [{ id: 'ga-1', activity_date: '2026-04-01', area_code_id: null, site_or_well: 'Well 1', details: {} }] };
        }
        return { data: [{ id: 'a-1', activity_date: '2026-04-01', activity_type: 'monitoring', status: 'verified', lead_operator_id: null, crew_operator_ids: [], area_code_id: null }] };
      }
      return { data: [] };
    });

    const res = await fetchKpiDashboardData(mock.getClient, '2026-03-01', '2026-04-01');
    assert.equal(res.error, null);
    assert.equal(res.acts.length, 1);
    assert.equal(res.gensetActs.length, 1);
    assert.equal(res.gensets.length, 0);
    assert.equal(res.pmTasks.length, 1);
    assert.equal(gensetActCalls, 2);
    assert.equal(pmCalls, 1);

    const errMock = makeChainClient((call) =>
      call.target === 'pm_tasks'
        ? { error: { message: 'column "completed_by_operator_ids" does not exist' } }
        : { data: [] },
    );
    const errRes = await fetchKpiDashboardData(errMock.getClient, '2026-03-01', '2026-04-01');
    assert.match(errRes.error ?? '', /completed_by_operator_ids/);
  });

  it('fetches operator adjacent assignments and employee accomplishment sources', async () => {
    const mock = makeChainClient((call) => {
      if (call.target === 'schedule_assignments') {
        return { data: [{ operator_id: 'op-1', schedule_date: '2026-04-01', shift_type_id: 'sh-1' }] };
      }
      if (call.target === 'daily_activities') {
        return { data: [{ id: 'act-1' }] };
      }
      if (call.target === 'accomplishment_reports') {
        return { data: [{ id: 'rep-1' }] };
      }
      return { data: [] };
    });

    const adj = await fetchOperatorAdjacentAssignments(mock.getClient, 'org-1', 'op-1', ['2026-03-31', '2026-04-01']);
    assert.equal(adj.length, 1);

    const sources = await fetchEmployeeAccomplishmentSources(mock.getClient, {
      orgId: 'org-1',
      opId: 'op-1',
      targetDate: '2026-04-01',
      queryDates: ['2026-04-01'],
      adjacentDates: ['2026-03-31', '2026-04-01'],
    });
    assert.equal(sources.error, null);
    assert.equal(sources.activities.length, 1);
    assert.equal(sources.reports.length, 1);
  });

  it('retries bulk print checked reports on missing signature column and respects verifier scoping', async () => {
    let attempt = 0;
    const mock = makeChainClient(() => {
      attempt += 1;
      if (attempt === 1) {
        return { error: { code: '42703', message: 'column accomplishment_reports.prepared_signature_data does not exist' } };
      }
      return { data: [{ id: 'rep-10' }] };
    });

    const res = await fetchCheckedAccomplishmentReportsForBulkPrint(mock.getClient, {
      orgId: 'org-1',
      userId: 'head-1',
      canVerify: true,
      scope: 'mine',
      employeeOpId: 'op-2',
      rangeFrom: '2026-04-01',
      rangeTo: '2026-04-30',
    });
    assert.equal(res.error, null);
    assert.equal(res.rows.length, 1);
    assert.equal(attempt, 2);
    const secondCallOps = mock.calls[1].ops;
    assert.ok(secondCallOps.some((o) => o.method === 'eq' && o.args[0] === 'assigned_head_id' && o.args[1] === 'head-1'));
    assert.ok(secondCallOps.some((o) => o.method === 'eq' && o.args[0] === 'operator_id' && o.args[1] === 'op-2'));
  });

  it('fetches existing schedule assignments and chunks schedule assignment upserts with partial-failure reporting', async () => {
    const fetchMock = makeChainClient(() => ({
      data: [{ operator_id: 'op-1', schedule_date: '2026-04-01', shift_type_id: 's-1', area_code_id: null }],
    }));
    const existing = await fetchExistingScheduleAssignmentsForRange(fetchMock.getClient, ['op-1'], '2026-04-01', '2026-04-30');
    assert.equal(existing.error, null);
    assert.equal(existing.rows.length, 1);

    let batchIdx = 0;
    const upsertMock = makeChainClient(() => {
      batchIdx += 1;
      if (batchIdx === 2) return { error: { message: 'rls denied' } };
      return { error: null };
    });
    const rows = Array.from({ length: 650 }, (_, i) => ({
      operator_id: `op-${i}`,
      schedule_date: '2026-04-01',
      shift_type_id: 's-1',
      area_code_id: null,
    }));
    const upRes = await upsertScheduleAssignmentsBatch(upsertMock.getClient, 'org-1', rows);
    assert.equal(upRes.error, 'Stopped after 500 rows: rls denied');
  });
});

describe('lib/org-chart-api updateOrgChartMetaRpc', () => {
  it('calls update_org_chart_meta RPC and surfaces error message', async () => {
    const okMock = makeChainClient(() => ({ error: null }));
    assert.deepEqual(
      await updateOrgChartMetaRpc(okMock.client as unknown as SupabaseClient, 'org-1', { title: 'Org' }),
      { error: null },
    );
    assert.equal(okMock.calls[0].target, 'update_org_chart_meta');

    const errMock = makeChainClient(() => ({ error: { message: 'forbidden' } }));
    assert.deepEqual(
      await updateOrgChartMetaRpc(errMock.client as unknown as SupabaseClient, 'org-1', { title: 'Org' }),
      { error: 'forbidden' },
    );
  });
});
