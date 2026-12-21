import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describeOffset, explainSkippedPmLogs, rankPmLinkCandidates, type PmLinkLog, type PmLinkTask } from '../pm-log-candidates.ts';
import { fetchPmLinkCandidates, linkLogToPmTask } from '../pm-manual-link-api.ts';

const task: PmLinkTask & { id: string } = {
  id: 't1',
  activity_type: 'genset_monitoring',
  title: 'Genset PMS',
  locations: ['Pavia Plant'],
  scheduled_date: '2026-12-10',
  status: 'planned',
};

function log(over: Partial<PmLinkLog> = {}): PmLinkLog {
  return {
    id: 'a1',
    activity_type: 'genset_monitoring',
    activity_date: '2026-12-17',
    site_or_well: 'Pavia Plant · Genset',
    pm_task_id: null,
    status: 'submitted',
    is_sample: false,
    lead_operator_id: 'op1',
    crew_operator_ids: ['op2'],
    ...over,
  };
}

describe('rankPmLinkCandidates', () => {
  it('trusts saved IDs across renames and distinguishes conflicting IDs from legacy hints', () => {
    const candidates = rankPmLinkCandidates({ ...task, locationIds: ['plant'] }, [
      log({ id: 'other', location_id: 'other' }),
      log({ id: 'legacy' }),
      log({ id: 'same', location_id: 'plant', site_or_well: 'Previous name' }),
    ]);
    assert.deepEqual(candidates.map(c => [c.log.id, c.siteMatch, c.verifiedSite]).sort(), [
      ['legacy', true, false], ['other', false, false], ['same', true, true],
    ]);
  });

  it('offers sent, unlinked, same-type logs within three weeks, even a week late', () => {
    const got = rankPmLinkCandidates(task, [log()]);
    assert.equal(got.length, 1);
    assert.equal(got[0].offsetDays, 7);
    assert.equal(got[0].siteMatch, true);
  });

  it('offers a log that is already linked to this very PM (it only needs completing)', () => {
    const got = rankPmLinkCandidates({ ...task, id: 't1' }, [log({ pm_task_id: 't1' }), log({ id: 'x', pm_task_id: 'other' })]);
    assert.deepEqual(got.map((c) => c.log.id), ['a1']);
  });

  it('explains why a nearby same-site log is not offered', () => {
    const skipped = explainSkippedPmLogs({ ...task, id: 't1' }, [
      log({ id: 'linked', activity_date: '2026-12-10', pm_task_id: 'other' }),
      log({ id: 'sent', activity_date: '2026-12-11', status: 'flagged' }),
      log({ id: 'far', activity_date: '2026-12-17', pm_task_id: 'other' }),
      log({ id: 'elsewhere', activity_date: '2026-12-10', site_or_well: 'BAR Well 3', pm_task_id: 'other' }),
      log({ id: 'ok', activity_date: '2026-12-10' }),
    ]);
    assert.deepEqual(skipped.map((s) => [s.log.id, s.reason]), [
      ['linked', 'already linked to another PM'],
      ['sent', 'not sent yet (status: flagged)'],
    ]);
  });

  it('leaves out drafts, samples, already linked logs, other types and logs too far away', () => {
    const got = rankPmLinkCandidates(task, [
      log({ id: 'draft', status: 'draft' }),
      log({ id: 'sample', is_sample: true }),
      log({ id: 'linked', pm_task_id: 'other' }),
      log({ id: 'type', activity_type: 'backwash' }),
      log({ id: 'far', activity_date: '2027-01-15' }),
      log({ id: 'ok' }),
    ]);
    assert.deepEqual(got.map((c) => c.log.id), ['ok']);
  });

  it('ranks the same site before a closer log at another site, then by distance', () => {
    const got = rankPmLinkCandidates(task, [
      log({ id: 'other-site-close', activity_date: '2026-12-10', site_or_well: 'BAR Well 3' }),
      log({ id: 'site-far', activity_date: '2026-12-24' }),
      log({ id: 'site-near', activity_date: '2026-12-12' }),
    ]);
    assert.deepEqual(got.map((c) => c.log.id), ['site-near', 'site-far', 'other-site-close']);
  });

  it('offers nothing for a task that is not planned', () => {
    assert.deepEqual(rankPmLinkCandidates({ ...task, status: 'done' }, [log()]), []);
  });

  it('describes the offset in words', () => {
    assert.equal(describeOffset(0), 'same day');
    assert.equal(describeOffset(1), '1 day later');
    assert.equal(describeOffset(-3), '3 days earlier');
  });
});

/** Records pm_tasks / daily_activities updates; `rows` is how many PM rows the still-planned update touches. */
function fakeSb(opts: { logs?: unknown[]; rows?: number; error?: string; otherPms?: unknown[] } = {}) {
  const calls: { table: string; patch: Record<string, unknown>; filters: string[] }[] = [];
  const sb = {
    from(table: string) {
      const state = { table, patch: {} as Record<string, unknown>, filters: [] as string[] };
      const chain: Record<string, unknown> = {};
      const self = new Proxy(chain, {
        get(_t, prop: string) {
          if (prop === 'then') {
            const isUpdate = Object.keys(state.patch).length > 0;
            if (isUpdate) calls.push(state);
            const result = isUpdate
              ? { data: Array.from({ length: table === 'pm_tasks' ? opts.rows ?? 1 : 1 }, () => ({ id: 'x' })), error: null }
              : { data: table === 'pm_tasks' ? opts.otherPms ?? [] : opts.logs ?? [], error: opts.error ? { message: opts.error } : null };
            return (resolve: (v: unknown) => void) => resolve(result);
          }
          if (prop === 'update') return (patch: Record<string, unknown>) => ((state.patch = patch), self);
          return (...args: unknown[]) => (state.filters.push(`${prop}:${args.join(',')}`), self);
        },
      });
      return self;
    },
  } as unknown as SupabaseClient;
  return { sb, calls };
}

describe('manual PM link API', () => {
  it('loads candidates for the PM type within the window and ranks them', async () => {
    const { sb } = fakeSb({ logs: [log({ id: 'b', activity_date: '2026-12-20' }), log()] });
    const res = await fetchPmLinkCandidates(() => sb, task);
    assert.equal(res.error, null);
    assert.deepEqual(res.candidates.map((c) => c.log.id), ['a1', 'b']);
    assert.deepEqual(res.skipped, []);
  });

  it('reports a load error instead of throwing', async () => {
    const res = await fetchPmLinkCandidates(() => fakeSb({ error: 'rls denied' }).sb, task);
    assert.deepEqual(res.candidates, []);
    assert.deepEqual(res.skipped, []);
    assert.equal(res.error, 'rls denied');
  });

  it('marks the PM done on the log date, credits lead and crew, and links the log', async () => {
    const { sb, calls } = fakeSb();
    const res = await linkLogToPmTask(() => sb, task, log());
    assert.deepEqual(res, { ok: true, errorMessage: null });
    assert.equal(calls[0].table, 'pm_tasks');
    assert.equal(calls[0].patch.completed_at, '2026-12-17');
    assert.deepEqual(calls[0].patch.completed_by_operator_ids, ['op1', 'op2']);
    assert.ok(calls[0].filters.includes('eq:status,planned'));
    assert.equal(calls[1].table, 'daily_activities');
    assert.deepEqual(calls[1].patch, { pm_task_id: 't1' });
  });

  it('refuses without linking when the PM was completed meanwhile', async () => {
    const { sb, calls } = fakeSb({ rows: 0 });
    const res = await linkLogToPmTask(() => sb, task, log());
    assert.equal(res.ok, false);
    assert.match(res.errorMessage ?? '', /no longer planned/);
    assert.equal(calls.filter((c) => c.table === 'daily_activities').length, 0);
  });
});

describe('moving a wrong-day link (log made on the 17th, linked to the PM of the 24th)', () => {
  const dec24 = { id: 'dec24', scheduled_date: '2026-12-24', status: 'planned', completed_at: null };

  it('offers the log and says which PM it moves from', () => {
    const got = rankPmLinkCandidates({ ...task, id: 't1', scheduled_date: '2026-12-17' }, [
      log({ activity_date: '2026-12-17', pm_task_id: 'dec24', linkedPm: dec24 }),
    ]);
    assert.equal(got.length, 1);
    assert.equal(got[0].movesFrom?.id, 'dec24');
  });

  it('does not move a log off a PM it legitimately completed', () => {
    const skipped = explainSkippedPmLogs({ ...task, id: 't1' }, [
      log({ activity_date: '2026-12-10', pm_task_id: 'dec10', linkedPm: { id: 'dec10', scheduled_date: '2026-12-10', status: 'done', completed_at: '2026-12-10' } }),
    ]);
    assert.deepEqual(skipped.map((s) => s.reason), ['already completed the PM of 2026-12-10']);
  });

  it('fetch attaches the PM each log is linked to', async () => {
    const { sb } = fakeSb({ logs: [log({ activity_date: '2026-12-17', pm_task_id: 'dec24' })], otherPms: [dec24] });
    const res = await fetchPmLinkCandidates(() => sb, { ...task, scheduled_date: '2026-12-17' });
    assert.equal(res.candidates[0]?.movesFrom?.id, 'dec24');
  });

  it('linking moves the log to this PM and leaves a still-planned PM alone', async () => {
    const { sb, calls } = fakeSb();
    const res = await linkLogToPmTask(() => sb, { ...task, scheduled_date: '2026-12-17' }, log({ pm_task_id: 'dec24', linkedPm: dec24 }));
    assert.equal(res.ok, true);
    const move = calls.find((c) => c.table === 'daily_activities')!;
    assert.deepEqual(move.patch, { pm_task_id: 't1' });
    assert.ok(move.filters.includes('eq:pm_task_id,dec24'), 'only moves the link it expects to find');
    assert.equal(calls.filter((c) => c.table === 'pm_tasks').length, 1, 'the planned PM is not touched');
  });

  it('reopens a PM that this log had completed on the wrong day', async () => {
    const wrong = { id: 'dec24', scheduled_date: '2026-12-24', status: 'done', completed_at: '2026-12-17' };
    const { sb, calls } = fakeSb();
    const res = await linkLogToPmTask(() => sb, { ...task, scheduled_date: '2026-12-17' }, log({ pm_task_id: 'dec24', linkedPm: wrong }));
    assert.equal(res.ok, true);
    const reopen = calls.filter((c) => c.table === 'pm_tasks').find((c) => c.patch.status === 'planned');
    assert.ok(reopen, 'the wrong-day PM goes back to planned');
    assert.ok(reopen.filters.includes('eq:id,dec24'));
  });
});
