import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyReviewRealtime,
  flaggedForMe,
  inReviewWindow,
  isRevisedLog,
  mergeReviewRows,
  otherDayLabel,
  pruneReviewWindow,
  needsReviewAttention,
  reviewWindowStart,
  revisedForReviewer,
  sortForReview,
} from '../activity-review-queue.ts';

type Row = {
  id: string;
  status: 'draft' | 'submitted' | 'verified' | 'flagged';
  review_note: string | null;
  activity_date: string;
  created_at: string;
  logged_by: string;
  lead_operator_id?: string | null;
  is_sample: boolean;
};
const row = (id: string, over: Partial<Row> = {}): Row => ({
  id,
  status: 'submitted',
  review_note: null,
  activity_date: '2026-12-10',
  created_at: `2026-12-10T0${id.length}:00:00Z`,
  logged_by: 'op',
  is_sample: false,
  ...over,
});

describe('review queue helpers', () => {
  it('classifies revised logs as submitted with a supervisor note still attached', () => {
    assert.equal(isRevisedLog(row('a', { review_note: 'fix pressure' })), true);
    assert.equal(isRevisedLog(row('b')), false);
    assert.equal(isRevisedLog(row('c', { status: 'flagged', review_note: 'x' })), false);
    assert.equal(needsReviewAttention(row('d', { status: 'flagged' })), true);
    assert.equal(needsReviewAttention(row('e', { status: 'verified', review_note: 'old' })), false);
  });

  it('sorts flagged first, then revised, keeping the original order within each group', () => {
    const rows = [
      row('s1'),
      row('r1', { review_note: 'n' }),
      row('f1', { status: 'flagged' }),
      row('v1', { status: 'verified' }),
      row('f2', { status: 'flagged' }),
      row('r2', { review_note: 'n' }),
    ];
    assert.deepEqual(sortForReview(rows).map((r) => r.id), ['f1', 'f2', 'r1', 'r2', 's1', 'v1']);
    assert.deepEqual(rows.map((r) => r.id), ['s1', 'r1', 'f1', 'v1', 'f2', 'r2'], 'input is not mutated');
  });

  it('lists only flagged logs the user can fix, oldest day first', () => {
    const rows = [
      row('new', { status: 'flagged', activity_date: '2026-12-11', logged_by: 'op' }),
      row('old', { status: 'flagged', activity_date: '2026-12-03', logged_by: 'op' }),
      row('theirs', { status: 'flagged', logged_by: 'someone-else' }),
      row('fine', { status: 'submitted', logged_by: 'op' }),
    ];
    assert.deepEqual(flaggedForMe(rows, 'op', false).map((r) => r.id), ['old', 'new']);
    assert.deepEqual(flaggedForMe(rows, 'admin', true).map((r) => r.id), ['old', 'theirs', 'new']);
    assert.deepEqual(flaggedForMe(rows, null, false), []);
  });

  it('lists revised logs for reviewers, never their own and never to non-reviewers', () => {
    const rows = [
      row('a', { review_note: 'n', activity_date: '2026-12-09', logged_by: 'op' }),
      row('mine', { review_note: 'n', logged_by: 'boss' }),
      row('sample', { review_note: 'n', is_sample: true }),
    ];
    assert.deepEqual(revisedForReviewer(rows, true, 'boss').map((r) => r.id), ['a']);
    assert.deepEqual(revisedForReviewer(rows, false, 'boss'), []);
  });

  it('includes admin proxy-logged revised logs only when lead_operator_id belongs to another operator', () => {
    const rows = [
      row('proxy-other', { review_note: 'n', logged_by: 'admin-1', lead_operator_id: 'op-1' }),
      row('proxy-self', { review_note: 'n', logged_by: 'admin-1', lead_operator_id: 'op-admin' }),
      row('proxy-unassigned', { review_note: 'n', logged_by: 'admin-1', lead_operator_id: null }),
    ];
    assert.deepEqual(
      revisedForReviewer(rows, true, 'admin-1', { isAdmin: true, operatorId: 'op-admin' }).map((r) => r.id),
      ['proxy-other'],
    );
    assert.deepEqual(
      revisedForReviewer(rows, true, 'admin-1', { isAdmin: false, operatorId: 'op-admin' }),
      [],
    );
  });

  it('lets live edits override the server snapshot so fixed logs leave the queue', () => {
    const snapshot = [row('x', { status: 'flagged', activity_date: '2026-12-03' })];
    const live = [row('x', { status: 'submitted', review_note: 'fixed', activity_date: '2026-12-03' })];
    const merged = mergeReviewRows(snapshot, live);
    assert.equal(merged.length, 1);
    assert.deepEqual(flaggedForMe(merged, 'op', false), []);
    assert.deepEqual(revisedForReviewer(merged, true, 'boss').map((r) => r.id), ['x']);
  });

  it('computes the 14-day review window', () => {
    assert.equal(reviewWindowStart('2026-12-12'), '2026-11-28');
    assert.equal(inReviewWindow('2026-11-28', '2026-12-12'), true);
    assert.equal(inReviewWindow('2026-11-27', '2026-12-12'), false);
    assert.equal(inReviewWindow('2026-12-13', '2026-12-12'), false);
  });

  it('labels logs from another day and drops rows outside the window', () => {
    assert.equal(otherDayLabel('2026-12-01', '2026-12-06'), 'Dec 1');
    assert.equal(otherDayLabel('2026-12-06', '2026-12-06'), '');
    assert.equal(otherDayLabel('2026-12-01'), '');
    assert.equal(otherDayLabel('not-a-date', '2026-12-06'), '');
    const kept = pruneReviewWindow([{ activity_date: '2026-11-01' }, { activity_date: '2026-12-02' }], '2026-12-06');
    assert.deepEqual(kept, [{ activity_date: '2026-12-02' }]);
  });
});

describe('applyReviewRealtime', () => {
  const today = '2026-12-12';
  const flagged = row('f', { status: 'flagged', review_note: 'fix', activity_date: '2026-12-10' });

  it('adds a flagged or revised log from another day and replaces one already listed', () => {
    const added = applyReviewRealtime([], flagged, today);
    assert.deepEqual(added.map((r) => r.id), ['f']);
    const revised = { ...flagged, status: 'submitted' as const };
    assert.equal(applyReviewRealtime(added, revised, today)[0].status, 'submitted');
    assert.equal(applyReviewRealtime(added, revised, today).length, 1);
  });

  it('ignores ordinary updates and returns the same list so nothing re-renders', () => {
    const list = [flagged];
    const plain = row('p', { status: 'verified', activity_date: '2026-12-09' });
    assert.equal(applyReviewRealtime(list, plain, today), list);
    assert.equal(applyReviewRealtime(list, row('q', { activity_date: '2026-12-09' }), today), list);
  });

  it('drops a log once it is verified or leaves the 14-day window', () => {
    assert.deepEqual(applyReviewRealtime([flagged], { ...flagged, status: 'verified' }, today), []);
    const old = row('o', { status: 'flagged', activity_date: '2026-11-01' });
    assert.deepEqual(applyReviewRealtime([old], old, today), []);
  });
});
