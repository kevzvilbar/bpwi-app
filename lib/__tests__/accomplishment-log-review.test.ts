import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeLogBlockers,
  describeRefresh,
  entryLogStates,
  linkedLogIds,
  refreshEntriesFromLogs,
  reportLogBlockers,
  type LinkedLog,
} from '../accomplishment-log-review.ts';
import {
  activityToAccomplishmentEntry,
  entrySnapshotKey,
  type AccomplishmentEntry,
} from '../accomplishment-form.ts';
import type { DailyActivityRow } from '../activity-types.ts';

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const ID_C = '33333333-3333-4333-8333-333333333333';

function act(id: string, over: Partial<DailyActivityRow> = {}): DailyActivityRow {
  return {
    id,
    activity_date: '2026-12-17',
    activity_type: 'genset_monitoring',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    started_at: '2026-12-17T01:00:00Z',
    completed_at: '2026-12-17T01:30:00Z',
    notes: 'ok',
    details: {},
    area_code_id: null,
    status: 'submitted',
    ...over,
  } as unknown as DailyActivityRow;
}

const log = (id: string, status: LinkedLog['status'], over: Partial<LinkedLog> = {}): LinkedLog => ({
  id,
  status,
  activity_type: 'genset_monitoring',
  activity_date: '2026-12-17',
  ...over,
});

function row(id: string, over: Partial<AccomplishmentEntry> = {}): AccomplishmentEntry {
  return {
    id: `r-${id}`,
    source_activity_id: id,
    column_id: null,
    others_specify: 'W.M',
    location_project: '',
    location_ph: '',
    location_blk: '',
    location_lot: '',
    time_started: '',
    time_finished: '',
    remarks: '',
    ...over,
  };
}

describe('report ↔ log review state', () => {
  it('only real log ids count: meter rows, manual rows and non-UUIDs are ignored', () => {
    const ids = linkedLogIds([
      row(ID_A),
      row(ID_A),
      row('pavia-meter-123'),
      row('not-a-uuid'),
      { ...row(ID_B), source_activity_id: null },
    ]);
    assert.deepEqual(ids, [ID_A]);
  });

  it('sending is blocked only by flagged logs', () => {
    const entries = [row(ID_A), row(ID_B), row(ID_C)];
    const logs = new Map([
      [ID_A, log(ID_A, 'flagged')],
      [ID_B, log(ID_B, 'submitted')],
      [ID_C, log(ID_C, 'verified')],
    ]);
    const blockers = reportLogBlockers(entries, logs, 'submit');
    assert.deepEqual(blockers.map((b) => b.id), [ID_A]);
    assert.match(describeLogBlockers(blockers, 'submit') ?? '', /Correct the 1 flagged log before sending: genset monitoring on 2026-12-17 \(flagged\)/);
  });

  it('approving is blocked by every log that is not verified yet', () => {
    const entries = [row(ID_A), row(ID_B), row(ID_C)];
    const logs = new Map([
      [ID_A, log(ID_A, 'flagged')],
      [ID_B, log(ID_B, 'submitted')],
      [ID_C, log(ID_C, 'draft')],
    ]);
    const blockers = reportLogBlockers(entries, logs, 'approve');
    assert.deepEqual(blockers.map((b) => b.state), ['flagged', 'awaiting', 'draft']);
    assert.match(describeLogBlockers(blockers, 'approve') ?? '', /3 logs are not verified yet/);
  });

  it('a fully verified report, sample logs and logs the reader cannot see never block', () => {
    const entries = [row(ID_A), row(ID_B), row(ID_C)];
    const logs = new Map([
      [ID_A, log(ID_A, 'verified')],
      [ID_B, log(ID_B, 'flagged', { is_sample: true })],
      // ID_C is not readable by this user: it is simply absent from the map
    ]);
    assert.deepEqual(reportLogBlockers(entries, logs, 'approve'), []);
    assert.equal(describeLogBlockers([], 'approve'), null);
  });

  it('shows a state per row that has a log, and none for meter or manual rows', () => {
    const entries = [row(ID_A), row('pavia-meter-9'), { ...row(ID_B), source_activity_id: null }];
    const states = entryLogStates(entries, new Map([[ID_A, log(ID_A, 'flagged')]]));
    assert.equal(states.get(`r-${ID_A}`), 'flagged');
    assert.equal(states.size, 1);
  });

  it('lists at most three logs and counts the rest', () => {
    const blockers = Array.from({ length: 5 }, (_, i) => ({ id: String(i), label: `log ${i}`, state: 'flagged' as const }));
    const text = describeLogBlockers(blockers, 'submit') ?? '';
    assert.match(text, /5 flagged logs/);
    assert.match(text, /and 2 more\./);
  });
});

describe('refreshing report rows from corrected logs', () => {
  const areas = new Map<string, string>();

  it('a synced row carries a snapshot of what the log produced', () => {
    const e = activityToAccomplishmentEntry(act(ID_A));
    assert.equal(e.source_snapshot, entrySnapshotKey(e));
  });

  it('replaces an untouched row with the corrected log, keeping its id and place', () => {
    const before = activityToAccomplishmentEntry(act(ID_A, { notes: 'wrong reading' }));
    const existing = [row('pavia-meter-1'), before, row(ID_B)];
    const out = refreshEntriesFromLogs(existing, [act(ID_A, { notes: 'right reading' })], areas);
    assert.equal(out.refreshed, 1);
    assert.equal(out.keptEdited, 0);
    assert.equal(out.entries[1].id, before.id);
    assert.match(out.entries[1].remarks, /right reading/);
    assert.doesNotMatch(out.entries[1].remarks, /wrong reading/);
    assert.equal(out.entries[0], existing[0]);
    assert.equal(out.entries[2], existing[2]);
    assert.equal(out.entries[1].source_snapshot, entrySnapshotKey(out.entries[1]));
  });

  it('keeps a row the operator edited by hand, and says so', () => {
    const before = activityToAccomplishmentEntry(act(ID_A, { notes: 'wrong reading' }));
    const edited = { ...before, remarks: `${before.remarks} — my own note` };
    const out = refreshEntriesFromLogs([edited], [act(ID_A, { notes: 'right reading' })], areas);
    assert.equal(out.refreshed, 0);
    assert.equal(out.keptEdited, 1);
    assert.equal(out.entries[0], edited);
    assert.match(describeRefresh(out) ?? '', /1 row differs from the corrected log but was kept because you edited it/);
  });

  it('keeps rows saved before snapshots existed when the log differs (cannot tell if they were edited)', () => {
    const legacy = { ...activityToAccomplishmentEntry(act(ID_A, { notes: 'old' })), source_snapshot: undefined };
    const out = refreshEntriesFromLogs([legacy], [act(ID_A, { notes: 'new' })], areas);
    assert.equal(out.keptEdited, 1);
    assert.equal(out.entries[0], legacy);
  });

  it('adopts the snapshot silently when a legacy row already matches its log', () => {
    const fresh = activityToAccomplishmentEntry(act(ID_A));
    const legacy = { ...fresh, source_snapshot: undefined };
    const out = refreshEntriesFromLogs([legacy], [act(ID_A)], areas);
    assert.equal(out.refreshed, 0);
    assert.equal(out.keptEdited, 0);
    assert.equal(out.entries[0].source_snapshot, entrySnapshotKey(fresh));
    assert.equal(describeRefresh(out), null);
  });

  it('leaves rows alone when their log is not in the list (deleted or hidden) or nothing changed', () => {
    const same = activityToAccomplishmentEntry(act(ID_A));
    const orphan = row(ID_C);
    const out = refreshEntriesFromLogs([same, orphan], [act(ID_A)], areas);
    assert.equal(out.entries[0], same);
    assert.equal(out.entries[1], orphan);
    assert.equal(describeRefresh(out), null);
  });

  it('follows a log that was corrected into another time of day', () => {
    const before = activityToAccomplishmentEntry(act(ID_A, { started_at: '2026-12-17T01:00:00Z' }));
    const out = refreshEntriesFromLogs([before], [act(ID_A, { started_at: '2026-12-17T03:00:00Z' })], areas);
    assert.equal(out.refreshed, 1);
    assert.notEqual(out.entries[0].time_started, before.time_started);
  });
});
