import assert from 'node:assert/strict';
import { setAuthUid, type SqlIntegrationContext } from './context.ts';

type PgErr = { code?: string; message?: string };

/** 096: reports cannot be sent with flagged logs or approved with unverified logs; flagging a log returns its report. */
export async function runAccomplishmentLogReviewGuard(ctx: SqlIntegrationContext) {
  const { db, adminId, mgrApproverId, orgId } = ctx;
  await setAuthUid(db, null);

  const refused = async (p: Promise<unknown>): Promise<PgErr> => {
    try {
      await p;
    } catch (e) {
      return e as PgErr;
    }
    assert.fail('expected the report/log review guard to refuse this');
  };

  const log = async (status: string, date: string, sample = false) =>
    (
      await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_date, activity_type, site_or_well, status, is_sample)
         values ($1, $2, $3, 'genset_monitoring', 'Pavia Plant', $4, $5) returning id`,
        [orgId, adminId, date, status, sample],
      )
    ).rows[0].id;
  const entriesFor = (...ids: string[]) =>
    JSON.stringify(ids.map((id, i) => ({ id: `e${i}`, source_activity_id: id, remarks: 'x' })));
  const report = async (date: string, status: string, entries: string, sample = false) =>
    (
      await db.query<{ id: string }>(
        `insert into accomplishment_reports (organization_id, report_date, submitted_by, assigned_head_id, status, entries, is_sample)
         values ($1, $2, $3, $4, $5, $6::jsonb, $7) returning id`,
        [orgId, date, adminId, mgrApproverId, status, entries, sample],
      )
    ).rows[0].id;
  const statusOf = async (id: string) =>
    (await db.query<{ status: string; checked_at: string | null; head_remarks: string | null }>(
      `select status, checked_at, head_remarks from accomplishment_reports where id = $1`, [id])).rows[0];

  // --- Sending ---------------------------------------------------------------------------------------------
  const flagged = await log('flagged', '2026-11-01');
  const submittedLog = await log('submitted', '2026-11-01');
  const verified = await log('verified', '2026-11-01');

  // A new report sent straight away with a flagged log is refused, naming the log.
  const sendErr = await refused(report('2026-11-01', 'submitted', entriesFor(flagged, verified)));
  assert.equal(sendErr.code, 'P0410');
  assert.match(sendErr.message ?? '', /REPORT_LOGS_FLAGGED/);
  assert.match(sendErr.message ?? '', /genset_monitoring on 2026-11-01 \(flagged\)/);

  // A draft may hold flagged logs; moving it to submitted is what is refused.
  const draft = await report('2026-11-02', 'draft', entriesFor(flagged));
  assert.equal((await refused(db.query(`update accomplishment_reports set status = 'submitted' where id = $1`, [draft]))).code, 'P0410');

  // Awaiting-review logs do not stop a report from being sent (only flagged ones do).
  await db.query(`update accomplishment_reports set entries = $2::jsonb where id = $1`, [draft, entriesFor(submittedLog, verified)]);
  await db.query(`update accomplishment_reports set status = 'submitted' where id = $1`, [draft]);
  assert.equal((await statusOf(draft)).status, 'submitted');

  // Meter rows, manual rows and ids that are not UUIDs are never looked up.
  await report('2026-11-03', 'submitted', JSON.stringify([
    { id: 'a', source_activity_id: 'pavia-meter-1' }, { id: 'b', source_activity_id: null }, { id: 'c', source_activity_id: 'junk' },
  ]));

  // Sample logs and sample reports are exempt.
  const sampleLog = await log('flagged', '2026-11-04', true);
  await report('2026-11-04', 'submitted', entriesFor(sampleLog));
  await report('2026-11-05', 'submitted', entriesFor(flagged), true);

  // --- Approving -------------------------------------------------------------------------------------------
  const readyReport = await report('2026-11-06', 'submitted', entriesFor(verified));
  const awaitingReport = await report('2026-11-07', 'submitted', entriesFor(verified, submittedLog));
  const flaggedLogForApprove = await log('flagged', '2026-11-08');
  const flaggedReport = await report('2026-11-08', 'draft', entriesFor(verified));
  await db.query(`update accomplishment_reports set entries = $2::jsonb where id = $1`, [flaggedReport, entriesFor(verified, flaggedLogForApprove)]);

  const approveErr = await refused(db.query(`update accomplishment_reports set status = 'checked' where id = $1`, [awaitingReport]));
  assert.equal(approveErr.code, 'P0410');
  assert.match(approveErr.message ?? '', /REPORT_LOGS_UNVERIFIED/);
  assert.match(approveErr.message ?? '', /\(submitted\)/);
  assert.equal((await refused(db.query(`update accomplishment_reports set status = 'checked' where id = $1`, [flaggedReport]))).code, 'P0410');

  // Once the head has verified the log the same report can be approved.
  await db.query(`update daily_activities set status = 'verified' where id = $1`, [submittedLog]);
  await db.query(`update accomplishment_reports set status = 'checked' where id = $1`, [awaitingReport]);
  await db.query(`update accomplishment_reports set status = 'checked' where id = $1`, [readyReport]);
  assert.equal((await statusOf(readyReport)).status, 'checked');

  // Returning a report is never blocked, whatever its logs are.
  await db.query(`update accomplishment_reports set status = 'returned' where id = $1`, [flaggedReport]);

  // --- Flagging a log returns the reports that contain it --------------------------------------------------
  const target = await log('submitted', '2026-11-10');
  const other = await log('submitted', '2026-11-10');
  const sentReport = await report('2026-11-10', 'submitted', entriesFor(target));
  const approvedSource = await log('verified', '2026-11-11');
  const approvedReport = await report('2026-11-11', 'submitted', entriesFor(approvedSource));
  await db.query(
    `update accomplishment_reports set status = 'checked', checked_at = now(), checked_by_name = 'Head' where id = $1`,
    [approvedReport],
  );
  const unrelated = await report('2026-11-12', 'submitted', entriesFor(other));
  const draftWithTarget = await report('2026-11-13', 'draft', entriesFor(target));
  const sampleReport = await report('2026-11-14', 'submitted', entriesFor(target), true);
  assert.notEqual((await statusOf(approvedReport)).checked_at, null);

  await db.query(`update daily_activities set status = 'flagged', review_note = 'wrong FM reading' where id = $1`, [target]);
  const returned = await statusOf(sentReport);
  assert.equal(returned.status, 'returned');
  assert.match(returned.head_remarks ?? '', /genset_monitoring.*2026-11-10.*flagged.*wrong FM reading/);
  assert.equal((await statusOf(unrelated)).status, 'submitted');
  assert.equal((await statusOf(draftWithTarget)).status, 'draft');
  assert.equal((await statusOf(sampleReport)).status, 'submitted');

  // An approved report is reopened and loses the head's check when one of its logs is flagged later.
  // (A verified log can be flagged again by a head: it is a status change like any other.)
  await db.query(`update daily_activities set status = 'flagged', review_note = 'recheck' where id = $1`, [approvedSource]);
  const reopened = await statusOf(approvedReport);
  assert.equal(reopened.status, 'returned');
  assert.equal(reopened.checked_at, null);
  const sig = await db.query<{ checked_by: string | null; checked_signature_data: string | null }>(
    `select checked_by, checked_signature_data from accomplishment_reports where id = $1`, [approvedReport]);
  assert.equal(sig.rows[0].checked_by, null);
  assert.equal(sig.rows[0].checked_signature_data, null);

  // Flagging a sample log leaves reports alone; an edit that keeps the log flagged does not fire again.
  const sampleTarget = await log('submitted', '2026-11-15', true);
  const sampleHolder = await report('2026-11-15', 'submitted', entriesFor(sampleTarget));
  await db.query(`update daily_activities set status = 'flagged' where id = $1`, [sampleTarget]);
  assert.equal((await statusOf(sampleHolder)).status, 'submitted');

  // The corrected flow works end to end: fix the log, send again.
  await db.query(`update daily_activities set status = 'submitted' where id = $1`, [target]);
  await db.query(`update accomplishment_reports set status = 'submitted' where id = $1`, [sentReport]);
  assert.equal((await statusOf(sentReport)).status, 'submitted');

  const probes = await db.query<{ n: number }>(
    `select count(*)::int as n from pg_trigger where tgname in ('trg_guard_accomplishment_report_log_review', 'trg_return_reports_for_flagged_activity')`);
  assert.equal(probes.rows[0].n, 2);
}
