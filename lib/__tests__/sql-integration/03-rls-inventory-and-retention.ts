import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function runRlsHardeningAndPiiPurge(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, mgrApproverId, orgId, opId, subUserId, assignedUserId, subOpId } = ctx;
  // 20. 037 Harden RLS, trigger integrity guards, and sample photo isolation
  // Re-apply 037 because sections 17-18 re-ran 034 and 035; also re-run at end for idempotency.
  const sql37 = fs.readFileSync(path.join(MIGRATIONS_DIR, '037_harden_rls_and_sample_photo_isolation.sql'), 'utf8');
  await db.exec(sql37);

  // Ensure two distinct operators, an unlinked operator, and a scheduler exist in orgId
  const unlinkedOpUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const schedUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  await setAuthUid(db, null);
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'unlinkedop@bpwaterworks.com', $2::jsonb)`,
    [unlinkedOpUserId, JSON.stringify({ full_name: 'Unlinked Op' })],
  );
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'scheduler@bpwaterworks.com', $2::jsonb)`,
    [schedUserId, JSON.stringify({ full_name: 'Org Scheduler' })],
  );
  await db.query(`update user_profiles set role = 'operator', is_active = true, operator_id = null where id = $1`, [
    unlinkedOpUserId,
  ]);
  await db.query(`update user_profiles set role = 'scheduler', is_active = true where id = $1`, [schedUserId]);

  // 20a. Sample photo path & URL isolation in enforce_sample_log_lifecycle()
  const validSamplePath = `${orgId}/2026-11-25/sample-valid.webp`;
  const validSampleUrl = `/api/activities/photo?path=${encodeURIComponent(validSamplePath)}`;
  const badRealPath = `${orgId}/2026-11-25/real-photo.webp`;
  const badForeignSamplePath = `99999999-9999-4999-8999-999999999999/2026-11-25/sample-foreign.webp`;

  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_storage_paths)
           values ($1, $2, 'pump_monitoring', true, $3::text[])`,
          [orgId, mgr1Id, [badRealPath]],
        ),
      ),
    /sample-\* paths/i,
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_storage_paths)
           values ($1, $2, 'pump_monitoring', true, $3::text[])`,
          [orgId, mgr1Id, [badForeignSamplePath]],
        ),
      ),
    /sample-\* paths/i,
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_urls)
           values ($1, $2, 'pump_monitoring', true, $3::text[])`,
          [orgId, mgr1Id, [`/api/activities/photo?path=${orgId}%2F2026-11-25%2Freal-photo.webp`]],
        ),
      ),
    /sample-\* objects/i,
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_urls)
           values ($1, $2, 'pump_monitoring', true, $3::text[])`,
          [orgId, mgr1Id, [`/storage/v1/object/public/activity-media/${badRealPath}`]],
        ),
      ),
    /sample-\* objects/i,
  );

  const isolatedSampleId = await runAs(mgr1Id, async () => {
    const r = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_storage_paths, photo_urls)
       values ($1, $2, 'pump_monitoring', true, $3::text[], $4::text[]) returning id`,
      [orgId, mgr1Id, [validSamplePath], [validSampleUrl, 'data:image/png;base64,AAA']],
    );
    return r.rows[0].id;
  }, true);

  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(`update daily_activities set photo_storage_paths = $2::text[] where id = $1`, [
          isolatedSampleId,
          [badRealPath],
        ]),
      ),
    /sample-\* paths/i,
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(`update daily_activities set photo_urls = $2::text[] where id = $1`, [
          isolatedSampleId,
          [`/api/activities/photo?path=${encodeURIComponent(badForeignSamplePath)}`],
        ]),
      ),
    /sample-\* objects/i,
  );

  // 20b. purge_expired_sample_records() skips paths referenced by live real activities & non-sample paths
  await setAuthUid(db, null);
  await db.query(`delete from sample_photo_cleanup`);
  const sharedSamplePath = `${orgId}/2026-11-25/sample-shared.webp`;
  const onlySamplePath = `${orgId}/2026-11-25/sample-only-37.webp`;
  await db.query(
    `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_storage_paths, photo_urls)
     values ($1, $2, 'pump_monitoring', false, $3::text[], $4::text[])`,
    [orgId, assignedUserId, [sharedSamplePath], [`/api/activities/photo?path=${encodeURIComponent(sharedSamplePath)}`]],
  );
  await db.exec(`
    alter table daily_activities disable trigger trg_daily_activities_sample_lifecycle;
    update daily_activities
    set sample_expires_at = now() - interval '1 minute',
        photo_storage_paths = array['${sharedSamplePath}', '${onlySamplePath}', '${badRealPath}']::text[],
        photo_urls = array['/api/activities/photo?path=' || '${sharedSamplePath}']::text[]
    where id = '${isolatedSampleId}';
    alter table daily_activities enable trigger trg_daily_activities_sample_lifecycle;
  `);
  await db.exec('begin; set local role service_role;');
  const purge37 = await db.query<{ activities_deleted: number }>(`select * from purge_expired_sample_records()`);
  await db.exec('commit;');
  assert.equal(purge37.rows[0]?.activities_deleted, 1);

  const queued37 = await db.query<{ storage_path: string }>(`select storage_path from sample_photo_cleanup order by storage_path`);
  assert.deepEqual(
    queued37.rows.map((r) => r.storage_path),
    [onlySamplePath],
    'purge must queue own-org sample-* path not referenced by any live activity, and skip shared/real paths',
  );
  const purgeAuth37 = await db.query<{ auth: boolean }>(
    `select has_function_privilege('authenticated', 'purge_expired_sample_records()', 'EXECUTE') as auth`,
  );
  assert.equal(purgeAuth37.rows[0]?.auth, false);

  // 20c. Tighten storage.objects "activity-media purge delete" policy
  const op1DraftObj = `${orgId}/2026-11-25/op1-draft.webp`;
  const op1VerifiedObj = `${orgId}/2026-11-25/op1-verified.webp`;
  const realSampleNamedObj = `${orgId}/2026-11-25/sample-attached-to-real.webp`;
  const otherMgrSampleObj = `${orgId}/2026-11-25/sample-other-mgr.webp`;
  const ownMgrSampleObj = `${orgId}/2026-11-25/sample-own-mgr.webp`;
  const schedTargetObj = `${orgId}/2026-11-25/sched-purge.webp`;

  await runAs(assignedUserId, async () => {
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [op1DraftObj]);
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [op1VerifiedObj]);
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [schedTargetObj]);
  }, true);
  await runAs(mgr1Id, async () => {
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [ownMgrSampleObj]);
  }, true);
  await runAs(mgrApproverId, async () => {
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [otherMgrSampleObj]);
    await db.query(
      `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_storage_paths)
       values ($1, $2, 'pump_monitoring', true, $3::text[])`,
      [orgId, mgrApproverId, [otherMgrSampleObj]],
    );
  }, true);
  await runAs(adminId, async () => {
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [realSampleNamedObj]);
    await db.query(
      `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_storage_paths)
       values ($1, $2, 'pump_monitoring', false, $3::text[])`,
      [orgId, adminId, [realSampleNamedObj]],
    );
    const actForVerify = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, status, is_sample, photo_storage_paths)
       values ($1, $2, 'pump_monitoring', 'verified', false, $3::text[]) returning id`,
      [orgId, assignedUserId, [op1VerifiedObj]],
    );
    assert.ok(actForVerify.rows[0].id);
  }, true);

  // Other operator cannot delete op1DraftObj (owner mismatch)
  await runAs(subUserId, async () => {
    const delOtherOp = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [op1DraftObj]);
    assert.equal(delOtherOp.affectedRows, 0, 'operator cannot delete another operator storage object');
  });
  // Owner operator cannot delete op1VerifiedObj (referenced by verified activity), CAN delete own unverified op1DraftObj
  await runAs(assignedUserId, async () => {
    const delVer = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [op1VerifiedObj]);
    assert.equal(delVer.affectedRows, 0, 'operator cannot delete photo referenced by verified activity');
    const delDraft = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [op1DraftObj]);
    assert.equal(delDraft.affectedRows, 1, 'operator can delete own unverified photo');
  }, true);
  // Manager cannot delete sample-* object referenced by real activity or another manager sample, CAN delete own sample object
  await runAs(mgr1Id, async () => {
    const delAttachedReal = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [realSampleNamedObj]);
    assert.equal(delAttachedReal.affectedRows, 0, 'manager cannot delete sample-* object attached to real activity');
    const delOtherMgr = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [otherMgrSampleObj]);
    assert.equal(delOtherMgr.affectedRows, 0, 'manager cannot delete sample-* object owned by another user activity');
    const delOwnSample = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [ownMgrSampleObj]);
    assert.equal(delOwnSample.affectedRows, 1, 'manager can delete own sample-* object');
  }, true);
  // Scheduler can purge org objects
  await runAs(schedUserId, async () => {
    const delSched = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [schedTargetObj]);
    assert.equal(delSched.affectedRows, 1, 'scheduler can delete org storage object');
  }, true);

  // 20d. Harden daily_activities insert policy & touch_daily_activities_updated_at()
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type)
           values ($1, $2, 'pump_monitoring')`,
          [orgId, subUserId],
        ),
      ),
    /row-level security|own user ID/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, status)
           values ($1, $2, 'pump_monitoring', 'verified')`,
          [orgId, assignedUserId],
        ),
      ),
    /draft or submitted/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, review_note)
           values ($1, $2, 'pump_monitoring', 'self-approved')`,
          [orgId, assignedUserId],
        ),
      ),
    /verification fields on insert/i,
  );

  const opActId = await runAs(assignedUserId, async () => {
    const r = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, status)
       values ($1, $2, 'pump_monitoring', 'submitted') returning id`,
      [orgId, assignedUserId],
    );
    return r.rows[0].id;
  }, true);

  await assert.rejects(
    () => runAs(assignedUserId, () => db.query(`update daily_activities set logged_by = $2 where id = $1`, [opActId, subUserId])),
    /creator cannot be reassigned|row-level security/i,
  );
  await assert.rejects(
    () => runAs(assignedUserId, () => db.query(`update daily_activities set status = 'verified' where id = $1`, [opActId])),
    /verify or flag/i,
  );

  await runAs(mgr1Id, async () => {
    await db.query(`update daily_activities set status = 'verified', verified_by = $2, verified_at = now() where id = $1`, [
      opActId,
      mgr1Id,
    ]);
  }, true);

  await assert.rejects(
    () => runAs(assignedUserId, () => db.query(`update daily_activities set notes = 'post-verify tamper' where id = $1`, [opActId])),
    /Verified activity logs cannot be modified by operators/i,
  );

  // 20e. Harden accomplishment_reports integrity trigger & update RLS
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into accomplishment_reports (organization_id, report_date, submitted_by, status)
           values ($1, '2026-11-25', $2, 'checked')`,
          [orgId, assignedUserId],
        ),
      ),
    /draft or submitted/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into accomplishment_reports (organization_id, report_date, submitted_by, head_remarks)
           values ($1, '2026-11-25', $2, 'pre-approved')`,
          [orgId, assignedUserId],
        ),
      ),
    /review fields on insert/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into accomplishment_reports (organization_id, report_date, submitted_by, assigned_head_id, status)
           values ($1, '2026-11-25', $2, $2, 'submitted')`,
          [orgId, assignedUserId],
        ),
      ),
    /assign themselves as reviewing head/i,
  );

  const opRepId = await runAs(assignedUserId, async () => {
    const r = await db.query<{ id: string }>(
      `insert into accomplishment_reports (organization_id, report_date, submitted_by, assigned_head_id, status)
       values ($1, '2026-11-25', $2, $3, 'submitted') returning id`,
      [orgId, assignedUserId, subUserId],
    );
    return r.rows[0].id;
  }, true);

  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(`update accomplishment_reports set status = 'checked' where id = $1`, [opRepId]),
      ),
    /check or return reports/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(`update accomplishment_reports set assigned_head_id = $2 where id = $1`, [opRepId, assignedUserId]),
      ),
    /assign themselves as reviewing head/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(`update accomplishment_reports set head_remarks = 'tamper', checked_by_name = 'Fake' where id = $1`, [opRepId]),
      ),
    /modify review fields/i,
  );

  // Self-assigned report inserted as service role cannot be checked by submitter even if assigned_head_id = submitted_by
  await setAuthUid(db, null);
  const selfAssignedRepRes = await db.query<{ id: string }>(
    `insert into accomplishment_reports (organization_id, report_date, submitted_by, assigned_head_id, status)
     values ($1, '2026-11-23', $2, $2, 'submitted') returning id`, // another date: one report per person per shift (090)
    [orgId, assignedUserId],
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(`update accomplishment_reports set status = 'checked', checked_by = $2 where id = $1`, [
          selfAssignedRepRes.rows[0].id,
          assignedUserId,
        ]),
      ),
    /check or return reports/i,
  );

  // Assigned head (different user) CAN review, but cannot change submitted_by, and checked reports become immutable
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(`update accomplishment_reports set submitted_by = $2 where id = $1`, [opRepId, subUserId]),
      ),
    /submitter cannot be changed|row-level security/i,
  );
  await runAs(subUserId, async () => {
    const chk = await db.query(
      `update accomplishment_reports set status = 'checked', checked_by = $2, checked_at = now(), head_remarks = 'Verified by head' where id = $1`,
      [opRepId, subUserId],
    );
    assert.equal(chk.affectedRows, 1);
  }, true);
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(`update accomplishment_reports set head_remarks = 're-edit' where id = $1`, [opRepId]),
      ),
    /Checked accomplishment reports cannot be modified/i,
  );

  // 20f. Fix job_orders update policy (no current_operator_id() is null bypass)
  await setAuthUid(db, null);
  const joUnassignedRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, assigned_operator_ids, created_by)
     values ($1, 'AUTO', 'Unassigned JO 037', '{}'::uuid[], $2) returning id`,
    [orgId, adminId],
  );
  const joOtherOpRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, assigned_operator_ids, created_by)
     values ($1, 'AUTO', 'Other Op JO 037', array[$2]::uuid[], $3) returning id`,
    [orgId, subOpId, adminId],
  );
  const joAssignedOpRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, assigned_operator_ids, created_by)
     values ($1, 'AUTO', 'Assigned Op JO 037', array[$2]::uuid[], $3) returning id`,
    [orgId, opId, adminId],
  );

  await runAs(unlinkedOpUserId, async () => {
    const updUnlinked = await db.query(`update job_orders set status = 'in_progress' where id = $1`, [joUnassignedRes.rows[0].id]);
    assert.equal(updUnlinked.affectedRows, 0, 'operator without linked operator_id cannot update job orders');
  });
  await runAs(assignedUserId, async () => {
    const updOther = await db.query(`update job_orders set status = 'in_progress' where id = $1`, [joOtherOpRes.rows[0].id]);
    assert.equal(updOther.affectedRows, 0, 'operator cannot update job order assigned only to another operator');
    const updMine = await db.query(`update job_orders set status = 'in_progress' where id = $1`, [joAssignedOpRes.rows[0].id]);
    assert.equal(updMine.affectedRows, 1, 'assigned operator can update own job order');
    const updOpen = await db.query(`update job_orders set status = 'in_progress' where id = $1`, [joUnassignedRes.rows[0].id]);
    assert.equal(updOpen.affectedRows, 1, 'linked operator can claim unassigned job order');
  });

  // Re-running 037 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql37);

  // 21. 038 GIN indexes on daily_activities photo arrays & RA 10173 telemetry PII retention purge
  const sql38 = fs.readFileSync(path.join(MIGRATIONS_DIR, '038_photo_paths_gin_and_telemetry_retention.sql'), 'utf8');
  await db.exec(sql38);

  // 21a. Verify both GIN indexes exist on daily_activities
  const ginIdxRes = await db.query<{ indexname: string; indexdef: string }>(
    `select indexname, indexdef
     from pg_indexes
     where schemaname = 'public'
       and tablename = 'daily_activities'
       and indexname in ('daily_activities_photo_storage_paths_gin_idx', 'daily_activities_photo_urls_gin_idx')
     order by indexname`,
  );
  assert.deepEqual(
    ginIdxRes.rows.map((r) => r.indexname),
    ['daily_activities_photo_storage_paths_gin_idx', 'daily_activities_photo_urls_gin_idx'],
  );
  for (const row of ginIdxRes.rows) {
    assert.match(row.indexdef, /using gin/i);
  }

  // 21b. Verify purge_expired_telemetry_pii(int) privileges (service_role only)
  const piiPrivs = await db.query<{ pub: boolean; anon: boolean; auth: boolean; svc: boolean }>(
    `select
       has_function_privilege('public', 'purge_expired_telemetry_pii(int)', 'EXECUTE') as pub,
       has_function_privilege('anon', 'purge_expired_telemetry_pii(int)', 'EXECUTE') as anon,
       has_function_privilege('authenticated', 'purge_expired_telemetry_pii(int)', 'EXECUTE') as auth,
       has_function_privilege('service_role', 'purge_expired_telemetry_pii(int)', 'EXECUTE') as svc`,
  );
  assert.deepEqual(piiPrivs.rows[0], { pub: false, anon: false, auth: false, svc: true });

  await setAuthUid(db, adminId);
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(() => db.query(`select * from purge_expired_telemetry_pii(365)`), /permission denied/i);
  await db.exec('rollback;');

  // 21c. Retention period < 30 days (or null) raises SQLSTATE 22023
  await setAuthUid(db, null);
  await db.exec('begin; set local role service_role;');
  await assert.rejects(
    () => db.query(`select * from purge_expired_telemetry_pii(29)`),
    (err: unknown) => {
      assert.match(err instanceof Error ? err.message : String(err), /Retention period must be at least 30 days/i);
      assert.equal((err as { code?: string }).code, '22023');
      return true;
    },
  );
  await db.exec('rollback;');

  await db.exec('begin; set local role service_role;');
  await assert.rejects(
    () => db.query(`select * from purge_expired_telemetry_pii(null)`),
    (err: unknown) => {
      assert.match(err instanceof Error ? err.message : String(err), /Retention period must be at least 30 days/i);
      assert.equal((err as { code?: string }).code, '22023');
      return true;
    },
  );
  await db.exec('rollback;');

  // 21d. Seed expired vs recent activities and closed vs open/recent job orders
  const expActRes = await db.query<{ id: string }>(
    `insert into daily_activities (organization_id, logged_by, activity_type, gps_lat, gps_lng, signature_data, notes, details, is_sample, created_at)
     values ($1, $2, 'pump_monitoring', 10.7202, 122.5621, 'data:image/png;base64,SIGOLD', 'Keep operational note', $3::jsonb, false, now() - interval '400 days')
     returning id`,
    [orgId, assignedUserId, JSON.stringify({ gpsSource: 'device', gpsAccuracyM: 8, pumpPressure: 42 })],
  );
  const expActId = expActRes.rows[0].id;

  const recentActRes = await db.query<{ id: string }>(
    `insert into daily_activities (organization_id, logged_by, activity_type, gps_lat, gps_lng, signature_data, notes, details, is_sample, created_at)
     values ($1, $2, 'pump_monitoring', 10.7300, 122.5700, 'data:image/png;base64,SIGNEW', 'Recent note', $3::jsonb, false, now() - interval '10 days')
     returning id`,
    [orgId, assignedUserId, JSON.stringify({ gpsSource: 'map_pin', gpsAccuracyM: 12 })],
  );
  const recentActId = recentActRes.rows[0].id;

  const expSampleActRes = await db.query<{ id: string }>(
    `insert into daily_activities (organization_id, logged_by, activity_type, gps_lat, gps_lng, signature_data, details, is_sample, created_at)
     values ($1, $2, 'pump_monitoring', 10.7400, 122.5800, 'sample-sig', $3::jsonb, true, now() - interval '400 days')
     returning id`,
    [orgId, mgr1Id, JSON.stringify({ gpsSource: 'device', gpsAccuracyM: 5 })],
  );
  const expSampleActId = expSampleActRes.rows[0].id;

  const expCompletedJoRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, status, contact_number, completed_at, created_at, updated_at, created_by, is_sample)
     values ($1, 'AUTO', 'Expired Completed JO', 'completed', '09171234567', now() - interval '400 days', now() - interval '405 days', now() - interval '400 days', $2, false)
     returning id`,
    [orgId, adminId],
  );
  const expCompletedJoId = expCompletedJoRes.rows[0].id;

  const expCancelledJoRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, status, contact_number, completed_at, created_at, updated_at, created_by, is_sample)
     values ($1, 'AUTO', 'Expired Cancelled JO', 'cancelled', '09181234567', null, now() - interval '410 days', now() - interval '400 days', $2, false)
     returning id`,
    [orgId, adminId],
  );
  const expCancelledJoId = expCancelledJoRes.rows[0].id;

  const openOldJoRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, status, contact_number, created_at, updated_at, created_by, is_sample)
     values ($1, 'AUTO', 'Open Old JO', 'in_progress', '09191234567', now() - interval '400 days', now() - interval '400 days', $2, false)
     returning id`,
    [orgId, adminId],
  );
  const openOldJoId = openOldJoRes.rows[0].id;

  const recentCompletedJoRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, status, contact_number, completed_at, created_at, updated_at, created_by, is_sample)
     values ($1, 'AUTO', 'Recent Completed JO', 'completed', '09201234567', now() - interval '10 days', now() - interval '15 days', now() - interval '10 days', $2, false)
     returning id`,
    [orgId, adminId],
  );
  const recentCompletedJoId = recentCompletedJoRes.rows[0].id;

  // Run telemetry PII retention purge as service_role
  await db.exec('begin; set local role service_role;');
  const purgePiiRes = await db.query<{ activities_scrubbed: number; job_orders_scrubbed: number }>(
    `select * from purge_expired_telemetry_pii(365)`,
  );
  await db.exec('commit;');
  assert.deepEqual(purgePiiRes.rows[0], { activities_scrubbed: 1, job_orders_scrubbed: 2 });

  // Expired real activity: GPS/signature/gpsMeta scrubbed, operational note & other details preserved
  const expActAfter = await db.query<{
    gps_lat: string | null;
    gps_lng: string | null;
    signature_data: string | null;
    notes: string | null;
    details: Record<string, unknown>;
  }>(`select gps_lat, gps_lng, signature_data, notes, details from daily_activities where id = $1`, [expActId]);
  assert.equal(expActAfter.rows[0].gps_lat, null);
  assert.equal(expActAfter.rows[0].gps_lng, null);
  assert.equal(expActAfter.rows[0].signature_data, null);
  assert.equal(expActAfter.rows[0].notes, 'Keep operational note');
  assert.deepEqual(expActAfter.rows[0].details, { pumpPressure: 42 });

  // Recent real activity & sample activity remain untouched
  const recentActAfter = await db.query<{
    gps_lat: string | null;
    gps_lng: string | null;
    signature_data: string | null;
    details: Record<string, unknown>;
  }>(`select gps_lat, gps_lng, signature_data, details from daily_activities where id = $1`, [recentActId]);
  assert.ok(recentActAfter.rows[0].gps_lat !== null);
  assert.ok(recentActAfter.rows[0].gps_lng !== null);
  assert.equal(recentActAfter.rows[0].signature_data, 'data:image/png;base64,SIGNEW');
  assert.deepEqual(recentActAfter.rows[0].details, { gpsSource: 'map_pin', gpsAccuracyM: 12 });

  const sampleActAfter = await db.query<{ gps_lat: string | null; signature_data: string | null }>(
    `select gps_lat, signature_data from daily_activities where id = $1`,
    [expSampleActId],
  );
  assert.ok(sampleActAfter.rows[0].gps_lat !== null);
  assert.equal(sampleActAfter.rows[0].signature_data, 'sample-sig');

  // Expired completed & cancelled JOs scrubbed; open & recent completed JOs intact
  const joContacts = await db.query<{ id: string; contact_number: string | null }>(
    `select id, contact_number from job_orders where id = any($1::uuid[])`,
    [[expCompletedJoId, expCancelledJoId, openOldJoId, recentCompletedJoId]],
  );
  const contactMap = new Map(joContacts.rows.map((r) => [r.id, r.contact_number]));
  assert.equal(contactMap.get(expCompletedJoId), null);
  assert.equal(contactMap.get(expCancelledJoId), null);
  assert.equal(contactMap.get(openOldJoId), '09191234567');
  assert.equal(contactMap.get(recentCompletedJoId), '09201234567');

  // Second run is a no-op
  await db.exec('begin; set local role service_role;');
  const purgePiiSecond = await db.query<{ activities_scrubbed: number; job_orders_scrubbed: number }>(
    `select * from purge_expired_telemetry_pii(365)`,
  );
  await db.exec('commit;');
  assert.deepEqual(purgePiiSecond.rows[0], { activities_scrubbed: 0, job_orders_scrubbed: 0 });

  // Re-running 038 migration is idempotent
  await db.exec(sql38);


  ctx.unlinkedOpUserId = unlinkedOpUserId;
  ctx.schedUserId = schedUserId;
}

export async function runInventoryAndFieldIntegrity(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, assignedUserId } = ctx;
  // 22. 039 Per-site consumables inventory, RLS & auto-sync triggers from daily_activities
  const sql39 = fs.readFileSync(path.join(MIGRATIONS_DIR, '039_consumables_inventory.sql'), 'utf8');
  await db.exec(sql39);

  // 22a. Starter items seeded automatically for existing org
  const starterItemsRes = await db.query<{ id: string; code: string; unit: string }>(
    `select id, code, unit from consumable_items where organization_id = $1 and code is not null order by sort_order`,
    [orgId],
  );
  assert.deepEqual(
    starterItemsRes.rows.map((r) => ({ code: r.code, unit: r.unit })),
    [
      { code: 'CHLORINE_GRAN', unit: 'kg' },
      { code: 'CHLORINE_LIQ', unit: 'L' },
      { code: 'CHLORINE_REAGENT', unit: 'pcs' },
      { code: 'PAC', unit: 'kg' },
      { code: 'POLYMER_CATIONIC', unit: 'kg' },
      { code: 'GASOLINE', unit: 'L' },
      { code: 'DIESEL', unit: 'L' },
      { code: 'BAG_FILTER_5UM', unit: 'pcs' },
      { code: 'BAG_FILTER_50UM', unit: 'pcs' },
      { code: 'BAG_FILTER_100UM', unit: 'pcs' },
      { code: 'BAG_FILTER_150UM', unit: 'pcs' },
      { code: 'BAG_FILTER_5UM_WASHED', unit: 'pcs' },
      { code: 'BAG_FILTER_50UM_WASHED', unit: 'pcs' },
      { code: 'BAG_FILTER_100UM_WASHED', unit: 'pcs' },
      { code: 'BAG_FILTER_150UM_WASHED', unit: 'pcs' },
    ],
  );
  const itemByCode = new Map(starterItemsRes.rows.map((r) => [r.code, r.id]));
  const clGranId = itemByCode.get('CHLORINE_GRAN')!;
  const gasId = itemByCode.get('GASOLINE')!;
  const dieselId = itemByCode.get('DIESEL')!;

  // 22b. Manager can add custom consumable + record opening stock; Operator is read-only under RLS
  await runAs(mgr1Id, async () => {
    const oilRes = await db.query<{ id: string }>(
      `insert into consumable_items (organization_id, name, category, unit, low_stock_threshold)
       values ($1, 'Engine Oil 15W-40', 'lubricant', 'L', 10) returning id`,
      [orgId],
    );
    assert.ok(oilRes.rows[0].id);

    const openRes = await db.query<{ id: string }>(
      `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, created_by)
       values ($1, $2, 'Well 4 BAR', 'opening_stock', 50, '2026-11-20', $3) returning id`,
      [orgId, clGranId, mgr1Id],
    );
    assert.ok(openRes.rows[0].id);
  }, true);

  // Manager cannot spoof activity-synced movement rows
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta)
           values ($1, $2, 'Well 4 BAR', 'activity_usage', -5)`,
          [orgId, clGranId],
        ),
      ),
    /row-level security/i,
  );

  // Operator can read inventory but cannot insert items or manual stock entries
  await runAs(assignedUserId, async () => {
    const readRes = await db.query<{ count: number }>(
      `select count(*)::int as count from consumable_movements where organization_id = $1`,
      [orgId],
    );
    assert.ok(readRes.rows[0].count >= 1);
  });
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into consumable_items (organization_id, name, unit) values ($1, 'Unauthorized', 'pcs')`,
          [orgId],
        ),
      ),
    /row-level security/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta)
           values ($1, $2, 'Well 4 BAR', 'delivery', 10)`,
          [orgId, clGranId],
        ),
      ),
    /row-level security/i,
  );

  // 22c. Operator real chlorine_refill & fuel logs auto-sync stock; sample logs do not
  let clActId = '';
  let sampleClActId = '';
  let distActId = '';
  let refillActId = '';
  let directRefillActId = '';
  let purchaseActId = '';

  await runAs(assignedUserId, async () => {
    const r1 = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'chlorine_refill', '2026-11-24', 'Well 4 BAR', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ chemicalType: 'Calcium Hypochlorite 70% (granules)', amountAdded: 4.5, amountUnit: 'kg' })],
    );
    clActId = r1.rows[0].id;

    const rDist = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'genset_fuel_distribution', '2026-11-25', 'Depot', $3::jsonb, false) returning id`,
      [
        orgId,
        assignedUserId,
        JSON.stringify({
          fuelType: 'Diesel',
          fuelDistributions: [
            { destinationSite: 'Well 4 BAR', liters: 40 },
            { destinationSite: 'Well 6 PR2', liters: 20 },
          ],
        }),
      ],
    );
    distActId = rDist.rows[0].id;

    const rRefill = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'genset_fuel_refill', '2026-11-25', 'Well 4 BAR', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ fuelType: 'Diesel', fuelSource: 'Stock Drum / Container', litersAdded: 15 })],
    );
    refillActId = rRefill.rows[0].id;

    const rDirect = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'genset_fuel_refill', '2026-11-25', 'Well 4 BAR', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ fuelType: 'Diesel', fuelSource: 'Direct Purchase', litersAdded: 30 })],
    );
    directRefillActId = rDirect.rows[0].id;

    const rPurch = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'genset_fuel_purchase', '2026-11-25', 'Pavia Plant', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ fuelType: 'Gasoline', litersPurchased: 25, receiptNumber: 'OR-991' })],
    );
    purchaseActId = rPurch.rows[0].id;
  }, true);

  await runAs(mgr1Id, async () => {
    const rSample = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'chlorine_refill', '2026-11-24', 'Well 4 BAR', $3::jsonb, true) returning id`,
      [orgId, mgr1Id, JSON.stringify({ chemicalType: 'Calcium Hypochlorite 70% (granules)', amountAdded: 99, amountUnit: 'kg' })],
    );
    sampleClActId = rSample.rows[0].id;
  }, true);

  // Update chlorine_refill from 4.5 -> 6.0 kg as admin and verify old -4.5 row is replaced
  await runAs(adminId, async () => {
    await db.query(
      `update daily_activities set details = $2::jsonb where id = $1`,
      [clActId, JSON.stringify({ chemicalType: 'Calcium Hypochlorite 70% (granules)', amountAdded: 6, amountUnit: 'kg' })],
    );
  }, true);

  await setAuthUid(db, null);
  const sampleMoves = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from consumable_movements where activity_id in ($1, $2)`,
    [sampleClActId, directRefillActId],
  );
  assert.equal(sampleMoves.rows[0].cnt, 0);

  const clBal = await db.query<{ total: string }>(
    `select sum(quantity_delta)::text as total from consumable_movements
     where organization_id = $1 and item_id = $2 and lower(btrim(site_name)) = 'well 4 bar'`,
    [orgId, clGranId],
  );
  assert.equal(Number(clBal.rows[0].total), 44); // 50 opening - 6 updated chlorine_refill

  const dieselWell4 = await db.query<{ total: string }>(
    `select sum(quantity_delta)::text as total from consumable_movements
     where organization_id = $1 and item_id = $2 and lower(btrim(site_name)) = 'well 4 bar'`,
    [orgId, dieselId],
  );
  assert.equal(Number(dieselWell4.rows[0].total), 25); // +40 distributed - 15 stock drum refill

  const gasPavia = await db.query<{ total: string; ref: string | null }>(
    `select sum(quantity_delta)::text as total, max(reference_no) as ref from consumable_movements
     where organization_id = $1 and item_id = $2 and lower(btrim(site_name)) = 'pavia plant'`,
    [orgId, gasId],
  );
  assert.equal(Number(gasPavia.rows[0].total), 25);
  assert.equal(gasPavia.rows[0].ref, 'OR-991');

  // Deleting an activity cascades cleanly and removes its auto movements
  assert.ok(distActId && refillActId && purchaseActId);
  await db.query(`delete from daily_activities where id = $1`, [distActId]);
  const distMovesAfterDel = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from consumable_movements where activity_id = $1`,
    [distActId],
  );
  assert.equal(distMovesAfterDel.rows[0].cnt, 0);

  // Re-running 039 migration is idempotent
  await db.exec(sql39);

  // 23. 040 Field Integrity & Inventory Hardening
  const sql40 = fs.readFileSync(path.join(MIGRATIONS_DIR, '040_field_integrity_and_inventory_hardening.sql'), 'utf8');
  await db.exec(sql40);

  // 23a. Operator cannot delete verified or flagged logs, while submitted & admin deletes work
  let opFuelActId = '';
  let opFlaggedActId = '';
  let opSubmittedActId = '';
  await runAs(assignedUserId, async () => {
    const rFuel = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'genset_fuel_refill', '2026-11-26', 'Well 4 BAR', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ fuelType: 'Diesel', fuelSource: 'Stock Drum / Container', litersAdded: 50 })],
    );
    opFuelActId = rFuel.rows[0].id;

    const rFlagged = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'chlorine_refill', '2026-11-26', 'Well 4 BAR', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ chemicalType: 'Calcium Hypochlorite 70% (granules)', amountAdded: 2, amountUnit: 'kg' })],
    );
    opFlaggedActId = rFlagged.rows[0].id;

    const rDraft = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, status, is_sample)
       values ($1, $2, 'pump_inspection', '2026-11-26', 'Well 4 BAR', 'submitted', false) returning id`,
      [orgId, assignedUserId],
    );
    opSubmittedActId = rDraft.rows[0].id;
  }, true);

  // Capture movement id before verifying so we also assert zero stock churn on status update
  const preVerifyMove = await db.query<{ id: string }>(
    `select id from consumable_movements where activity_id = $1`,
    [opFuelActId],
  );
  assert.equal(preVerifyMove.rowCount, 1);
  const fuelMoveId = preVerifyMove.rows[0].id;

  // Admin verifies opFuelActId & flags opFlaggedActId
  await runAs(adminId, async () => {
    await db.query(
      `update daily_activities set status = 'verified', verified_by = $2, verified_at = now() where id = $1`,
      [opFuelActId, adminId],
    );
    await db.query(
      `update daily_activities set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Check reading' where id = $1`,
      [opFlaggedActId, adminId],
    );
  }, true);

  const postVerifyMove = await db.query<{ id: string }>(
    `select id from consumable_movements where activity_id = $1`,
    [opFuelActId],
  );
  assert.equal(postVerifyMove.rows[0]?.id, fuelMoveId, 'Verifying must not delete and recreate stock movements');

  // Operator DELETE on verified or flagged log deletes 0 rows; submitted log still deletes
  await runAs(assignedUserId, async () => {
    const delVerified = await db.query(`delete from daily_activities where id = $1`, [opFuelActId]);
    assert.equal(delVerified.rowCount, 0);

    const delFlagged = await db.query(`delete from daily_activities where id = $1`, [opFlaggedActId]);
    assert.equal(delFlagged.rowCount, 0);

    const delSubmitted = await db.query(`delete from daily_activities where id = $1`, [opSubmittedActId]);
    assert.equal(delSubmitted.rowCount, 1);
  }, true);

  // Verified 50L deduction & flagged row remain intact
  await setAuthUid(db, null);
  const intactMove = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from consumable_movements where activity_id = $1`,
    [opFuelActId],
  );
  assert.equal(intactMove.rows[0].cnt, 1);

  // Admin can still delete verified/flagged rows (clean up test rows so cumulative balances match)
  await runAs(adminId, async () => {
    const adminDel1 = await db.query(`delete from daily_activities where id = $1`, [opFuelActId]);
    const adminDel2 = await db.query(`delete from daily_activities where id = $1`, [opFlaggedActId]);
    assert.equal(adminDel1.rowCount, 1);
    assert.equal(adminDel2.rowCount, 1);
  }, true);

  // 23b. Server-controlled received_at resists backdating while preserving device created_at
  await setAuthUid(db, null);
  let backdatedId = '';
  await runAs(assignedUserId, async () => {
    const backRes = await db.query<{ id: string; created_at: string; received_at: string; diff_days: number }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, created_at, received_at, is_sample)
       values ($1, $2, 'pump_inspection', '2026-08-01', 'Well 4 BAR', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', false)
       returning id, created_at::text, received_at::text, extract(epoch from (received_at - created_at)) / 86400.0 as diff_days`,
      [orgId, assignedUserId],
    );
    backdatedId = backRes.rows[0].id;
    assert.ok(backRes.rows[0].created_at.startsWith('2026-08-01'));
    assert.ok(backRes.rows[0].diff_days > 30, 'Server received_at must ignore backdated client value');

    const updRes = await db.query<{ same_receipt: boolean }>(
      `update daily_activities set notes = 'edited', received_at = '2020-01-01T00:00:00Z'
       where id = $1 returning received_at > '2026-09-01T00:00:00Z'::timestamptz as same_receipt`,
      [backdatedId],
    );
    assert.equal(updRes.rows[0].same_receipt, true);
  }, true);

  // 23c. seed_default_consumables(uuid) locked down from public/anon/authenticated, triggers still work
  await setAuthUid(db, null);
  const seedPriv = await db.query<{ pub: boolean; anon: boolean; auth: boolean; svc: boolean }>(
    `select
       has_function_privilege('public', 'seed_default_consumables(uuid)', 'EXECUTE') as pub,
       has_function_privilege('anon', 'seed_default_consumables(uuid)', 'EXECUTE') as anon,
       has_function_privilege('authenticated', 'seed_default_consumables(uuid)', 'EXECUTE') as auth,
       has_function_privilege('service_role', 'seed_default_consumables(uuid)', 'EXECUTE') as svc`,
  );
  assert.deepEqual(seedPriv.rows[0], { pub: false, anon: false, auth: false, svc: true });

  await db.exec('begin; set local role anon;');
  await assert.rejects(() => db.query(`select seed_default_consumables($1)`, [orgId]), /permission denied/i);
  await db.exec('rollback;');

  await setAuthUid(db, assignedUserId);
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(() => db.query(`select seed_default_consumables($1)`, [orgId]), /permission denied/i);
  await db.exec('rollback;');

  await setAuthUid(db, null);
  const seededOrgRes = await db.query<{ id: string }>(
    `insert into organizations (name) values ('Triggered Org Test') returning id`,
  );
  const triggeredSeedCount = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from consumable_items where organization_id = $1`,
    [seededOrgRes.rows[0].id],
  );
  assert.equal(triggeredSeedCount.rows[0].cnt, 4);

  // 23d. Reject comma quantities, ambiguous chlorine types, and unrecognized fuel types
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'genset_fuel_refill', '2026-11-26', 'Well 4 BAR', $3::jsonb, false)`,
          [orgId, assignedUserId, JSON.stringify({ fuelType: 'Diesel', fuelSource: 'Stock Drum / Container', litersAdded: '1,000' })],
        ),
      ),
    /Invalid consumable quantity/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'genset_fuel_refill', '2026-11-26', 'Well 4 BAR', $3::jsonb, false)`,
          [orgId, assignedUserId, JSON.stringify({ fuelType: 'Kerosene', fuelSource: 'Stock Drum / Container', litersAdded: 10 })],
        ),
      ),
    /Unrecognized fuelType/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', '2026-11-26', 'Well 4 BAR', $3::jsonb, false)`,
          [orgId, assignedUserId, JSON.stringify({ chemicalType: 'Unclear Chemical', amountAdded: 5, amountUnit: 'kg' })],
        ),
      ),
    /Unrecognized chlorine chemicalType/i,
  );

  // 23e. DB balance aggregation RPC returns accurate org-scoped balances for authenticated users
  await setAuthUid(db, null);
  const rpcPriv = await db.query<{ anon: boolean; auth: boolean }>(
    `select
       has_function_privilege('anon', 'get_consumable_site_balances()', 'EXECUTE') as anon,
       has_function_privilege('authenticated', 'get_consumable_site_balances()', 'EXECUTE') as auth`,
  );
  assert.deepEqual(rpcPriv.rows[0], { anon: false, auth: true });

  await runAs(assignedUserId, async () => {
    const balRows = await db.query<{ site_key: string; item_id: string; balance: string }>(
      `select site_key, item_id::text, balance::text from get_consumable_site_balances()`,
    );
    const byCell = new Map(balRows.rows.map((r) => [`${r.site_key}::${r.item_id}`, Number(r.balance)]));
    assert.equal(byCell.get(`well 4 bar::${clGranId}`), 44);
    assert.equal(byCell.get(`well 4 bar::${dieselId}`), -15); // distActId (+40) deleted above, leaving refillActId (-15)
    assert.equal(byCell.get(`pavia plant::${gasId}`), 25);
  });

  // Re-running 040 migration is idempotent
  await db.exec(sql40);

  // 24. 041 Harden Reviewed Deletes & Chlorine Units
  const sql41 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '041_harden_reviewed_deletes_and_chlorine_units.sql'),
    'utf8',
  );
  await db.exec(sql41);

  // 24a. Two-step bypass (flagged -> reset status='submitted' -> delete) is blocked by verified_at IS NOT NULL
  let flaggedBypassId = '';
  let sampleOwnFlaggedId = '';
  await runAs(assignedUserId, async () => {
    const rFuel = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'genset_fuel_refill', '2026-11-27', 'Well 4 BAR', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ fuelType: 'Diesel', fuelSource: 'Stock Drum / Container', litersAdded: 50 })],
    );
    flaggedBypassId = rFuel.rows[0].id;
  }, true);

  await runAs(mgr1Id, async () => {
    const rSample = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
       values ($1, $2, 'pump_inspection', '2026-11-27', 'Well 4 BAR', true) returning id`,
      [orgId, mgr1Id],
    );
    sampleOwnFlaggedId = rSample.rows[0].id;
  }, true);

  await runAs(adminId, async () => {
    await db.query(
      `update daily_activities set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Recheck liters' where id = $1`,
      [flaggedBypassId, adminId],
    );
    await db.query(
      `update daily_activities set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Sample check' where id = $1`,
      [sampleOwnFlaggedId, adminId],
    );
  }, true);

  await runAs(assignedUserId, async () => {
    // Operator edits and resets status back to submitted while verified_at stays intact
    const resetRes = await db.query<{ status: string }>(
      `update daily_activities set status = 'submitted', notes = 'Corrected' where id = $1 returning status`,
      [flaggedBypassId],
    );
    assert.equal(resetRes.rows[0]?.status, 'submitted');

    // Delete STILL removes 0 rows because verified_at IS NOT NULL
    const delAfterReset = await db.query(`delete from daily_activities where id = $1`, [flaggedBypassId]);
    assert.equal(delAfterReset.rowCount, 0);
  }, true);

  await runAs(mgr1Id, async () => {
    // Non-admin creator (department head) can still delete their own reviewed sample log
    const delSample = await db.query(`delete from daily_activities where id = $1`, [sampleOwnFlaggedId]);
    assert.equal(delSample.rowCount, 1);
  }, true);

  // 50L diesel stock deduction remains intact
  await setAuthUid(db, null);
  const intactBypassMove = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from consumable_movements where activity_id = $1`,
    [flaggedBypassId],
  );
  assert.equal(intactBypassMove.rows[0].cnt, 1);

  // Admin cleanup works
  await runAs(adminId, async () => {
    const adminCleanup = await db.query(`delete from daily_activities where id = $1`, [flaggedBypassId]);
    assert.equal(adminCleanup.rowCount, 1);
  }, true);

  // 24b. Missing chemicalType and unit mismatches (liquid in kg / granules in L) are rejected
  const clLiqId = starterItemsRes.rows[1].id;
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', '2026-11-27', 'Well 4 BAR', $3::jsonb, false)`,
          [orgId, assignedUserId, JSON.stringify({ chemicalType: '', amountAdded: 5, amountUnit: 'kg' })],
        ),
      ),
    /Unrecognized or missing chlorine chemicalType/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', '2026-11-27', 'Well 4 BAR', $3::jsonb, false)`,
          [orgId, assignedUserId, JSON.stringify({ chemicalType: 'Sodium Hypochlorite 12.5% (liquid)', amountAdded: 5, amountUnit: 'kg' })],
        ),
      ),
    /Liquid chlorine .* requires unit L/i,
  );
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', '2026-11-27', 'Well 4 BAR', $3::jsonb, false)`,
          [orgId, assignedUserId, JSON.stringify({ chemicalType: 'Calcium Hypochlorite 70% (granules)', amountAdded: 5, amountUnit: 'L' })],
        ),
      ),
    /Granular chlorine .* requires unit kg/i,
  );

  // Valid Liquid (L) deducts CHLORINE_LIQ
  await runAs(assignedUserId, async () => {
    const liqOk = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'chlorine_refill', '2026-11-27', 'Well 4 BAR', $3::jsonb, false) returning id`,
      [orgId, assignedUserId, JSON.stringify({ chemicalType: 'Sodium Hypochlorite 12.5% (liquid)', amountAdded: 12.5, amountUnit: 'L' })],
    );
    const mv = await db.query<{ item_id: string; delta: string }>(
      `select item_id::text, quantity_delta::text as delta from consumable_movements where activity_id = $1`,
      [liqOk.rows[0].id],
    );
    assert.equal(mv.rows[0]?.item_id, clLiqId);
    assert.equal(Number(mv.rows[0]?.delta), -12.5);
  }, true);

  // Re-running 041 migration is idempotent
  await db.exec(sql41);

}

export async function runPhotoRetentionAndRoleBoundaries(ctx: SqlIntegrationContext) {
  const { db, runAs, assertBlockedSql, adminId, mgr1Id, orgId, opId, subUserId, assignedUserId, subOpId, schedUserId } = ctx;
  // 25. 042 Photo storage RLS, photo_hold, 180d/365d retention, expanded PII cleanup, and viewer JO exclusion
  const sql42 = fs.readFileSync(path.join(MIGRATIONS_DIR, '042_photo_storage_retention_and_jo_rls.sql'), 'utf8');
  await setAuthUid(db, null);
  await db.exec(sql42);
  await db.exec(`
    grant usage on schema storage to authenticated;
    grant select on storage.objects to authenticated;
    grant select on job_orders to authenticated;
  `);

  const viewerUserId = 'aaaaaaaa-4242-4242-8424-aaaaaaaaaaaa';
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
     values ($1, 'viewer042@bpwi.test', $2::jsonb, $3::jsonb)`,
    [viewerUserId, JSON.stringify({ full_name: 'Viewer User' }), JSON.stringify({ organization_id: orgId })],
  );
  await db.query(`update user_profiles set role = 'viewer', is_active = true where id = $1`, [viewerUserId]);

  // 25a. Storage object read RLS follows daily_activities visibility
  const pathAssignedOp = `${orgId}/2026-11-28/assigned-op.webp`;
  const pathSubOp = `${orgId}/2026-11-28/sub-op.webp`;
  const pathMgrSample = `${orgId}/2026-11-28/sample-mgr.webp`;

  await db.query(
    `insert into storage.objects (bucket_id, name, owner)
     values ('activity-media', $1, $4), ('activity-media', $2, $5), ('activity-media', $3, $6)`,
    [pathAssignedOp, pathSubOp, pathMgrSample, assignedUserId, subUserId, mgr1Id],
  );

  await runAs(
    assignedUserId,
    () =>
      db.query(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, photo_urls, photo_storage_paths, is_sample)
         values ($1, $2, $3, 'pump_monitoring', '2026-11-28', array[$4], array[$5], false)`,
        [orgId, assignedUserId, opId, `/api/activities/photo?path=${pathAssignedOp}`, pathAssignedOp],
      ),
    true,
  );
  await runAs(
    subUserId,
    () =>
      db.query(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, photo_urls, photo_storage_paths, is_sample)
         values ($1, $2, $3, 'pump_monitoring', '2026-11-28', array[$4], array[$5], false)`,
        [orgId, subUserId, subOpId, `/api/activities/photo?path=${pathSubOp}`, pathSubOp],
      ),
    true,
  );
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, photo_urls, photo_storage_paths, is_sample)
         values ($1, $2, 'pump_monitoring', '2026-11-28', array[$3], array[$4], true)`,
        [orgId, mgr1Id, `/api/activities/photo?path=${pathMgrSample}`, pathMgrSample],
      ),
    true,
  );

  // Viewer sees 0 photos in storage.objects
  await runAs(viewerUserId, async () => {
    const res = await db.query<{ name: string }>(
      `select name from storage.objects where bucket_id = 'activity-media' and name = any($1::text[])`,
      [[pathAssignedOp, pathSubOp, pathMgrSample]],
    );
    assert.deepEqual(res.rows, []);
  });

  // Substitute operator only sees their own real log's photo, never assignedUser's or manager's sample
  await runAs(subUserId, async () => {
    const res = await db.query<{ name: string }>(
      `select name from storage.objects where bucket_id = 'activity-media' and name = any($1::text[])`,
      [[pathAssignedOp, pathSubOp, pathMgrSample]],
    );
    assert.deepEqual(
      res.rows.map((r) => r.name),
      [pathSubOp],
    );
  });

  // Manager sees both real logs and their own sample log
  await runAs(mgr1Id, async () => {
    const res = await db.query<{ name: string }>(
      `select name from storage.objects where bucket_id = 'activity-media' and name = any($1::text[]) order by name`,
      [[pathAssignedOp, pathSubOp, pathMgrSample]],
    );
    assert.deepEqual(
      res.rows.map((r) => r.name),
      [pathAssignedOp, pathMgrSample, pathSubOp].sort(),
    );
  });

  // 25b. Operator cannot set photo_hold; supervisor can place/release; 180d & 365d expiry bounds hold
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, photo_hold)
           values ($1, $2, 'pump_monitoring', '2026-11-28', true)`,
          [orgId, subUserId],
        ),
      ),
    /Only supervisors can place an evidence photo hold/i,
  );

  const subHoldActRes = await runAs(
    subUserId,
    () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, photos_expires_at)
         values ($1, $2, $3, 'meter_test', '2026-11-28', null)
         returning id`,
        [orgId, subUserId, subOpId],
      ),
    true,
  );
  const subHoldActId = subHoldActRes.rows[0].id;

  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(`update daily_activities set photo_hold = true where id = $1`, [subHoldActId]),
      ),
    /Only supervisors can modify photo holds/i,
  );

  await runAs(
    mgr1Id,
    async () => {
      const held = await db.query<{ photo_hold: boolean }>(
        `update daily_activities set photo_hold = true, photo_hold_by = $2, photo_hold_at = now() where id = $1 returning photo_hold`,
        [subHoldActId, mgr1Id],
      );
      assert.equal(held.rows[0]?.photo_hold, true);
    },
    true,
  );

  // 180d default for meter_test with photo & null photos_expires_at, and 365d ceiling enforcement
  const meterRetentionRes = await runAs(
    subUserId,
    () =>
      db.query<{ exp_days: number; capped_days: number }>(
        `with ins1 as (
           insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, photo_urls, photos_expires_at)
           values ($1, $2, $3, 'meter_test', '2026-11-28', array['https://x.test/a.webp'], null)
           returning extract(epoch from (photos_expires_at - created_at)) / 86400.0 as exp_days
         ), ins2 as (
           insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, photo_urls, photos_expires_at)
           values ($1, $2, $3, 'leak_repair', '2026-11-28', array['https://x.test/b.webp'], now() + interval '500 days')
           returning extract(epoch from (photos_expires_at - created_at)) / 86400.0 as capped_days
         )
         select round(ins1.exp_days)::int as exp_days, round(ins2.capped_days)::int as capped_days from ins1, ins2`,
        [orgId, subUserId, subOpId],
      ),
    true,
  );
  assert.equal(meterRetentionRes.rows[0]?.exp_days, 180);
  assert.equal(meterRetentionRes.rows[0]?.capped_days, 365);

  // 25c. Expanded 365-day PII purge scrubs witnessedBy/witnessName/accountName & JO account_name while keeping account_number
  await setAuthUid(db, null);
  const oldWitnessActRes = await db.query<{ id: string }>(
    `insert into daily_activities (organization_id, logged_by, activity_type, details, is_sample, created_at)
     values ($1, $2, 'meter_test', $3::jsonb, false, now() - interval '400 days')
     returning id`,
    [orgId, assignedUserId, JSON.stringify({ witnessedBy: 'Maria Santos', witnessName: 'Pedro', accountName: 'Ana Reyes', meterReading: 42 })],
  );
  const oldPiiJoRes = await db.query<{ id: string }>(
    `insert into job_orders (organization_id, jo_number, title, status, account_number, account_name, contact_number, completed_at, created_at, updated_at, created_by, is_sample)
     values ($1, 'AUTO', 'Old PII JO', 'completed', '123456789012', 'Juan Dela Cruz', '09170001111', now() - interval '400 days', now() - interval '405 days', now() - interval '400 days', $2, false)
     returning id`,
    [orgId, adminId],
  );

  await db.exec('begin; set local role service_role;');
  await db.query(`select * from purge_expired_telemetry_pii(365)`);
  await db.exec('commit;');

  const scrubbedAct = await db.query<{ details: Record<string, unknown> }>(
    `select details from daily_activities where id = $1`,
    [oldWitnessActRes.rows[0].id],
  );
  assert.deepEqual(scrubbedAct.rows[0]?.details, { meterReading: 42 });

  const scrubbedJo = await db.query<{ account_number: string | null; account_name: string | null; contact_number: string | null }>(
    `select account_number, account_name, contact_number from job_orders where id = $1`,
    [oldPiiJoRes.rows[0].id],
  );
  assert.deepEqual(scrubbedJo.rows[0], {
    account_number: '123456789012',
    account_name: null,
    contact_number: null,
  });

  // 25d. Viewer role cannot read job_orders; operator can
  await runAs(viewerUserId, async () => {
    const joViewerRes = await db.query<{ cnt: number }>(`select count(*)::int as cnt from job_orders`);
    assert.equal(joViewerRes.rows[0]?.cnt, 0);
  });
  await runAs(subUserId, async () => {
    const joOpRes = await db.query<{ cnt: number }>(`select count(*)::int as cnt from job_orders`);
    assert.ok((joOpRes.rows[0]?.cnt ?? 0) > 0);
  });

  // Re-running 042 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql42);

  // 26. 043 Role boundaries (user_profiles WITH CHECK, scheduler/manager limits) and log date/created_at locks
  const sql43 = fs.readFileSync(path.join(MIGRATIONS_DIR, '043_harden_role_boundaries_and_log_dates.sql'), 'utf8');
  await setAuthUid(db, null);
  await db.exec(sql43);
  await db.exec(`
    grant select, insert, update, delete on user_profiles, daily_activities, job_orders, shift_handovers, accomplishment_reports to authenticated;
  `);


  // 26a. Non-admin cannot insert an admin user_profiles row for a login without a profile
  const orphanUserId = 'cccccccc-4343-4343-8434-cccccccccccc';
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
     values ($1, 'orphan043@bpwi.test', $2::jsonb, $3::jsonb)`,
    [orphanUserId, JSON.stringify({ full_name: 'Orphan User' }), JSON.stringify({ organization_id: orgId })],
  );
  await db.query(`delete from user_profiles where id = $1`, [orphanUserId]);

  for (const [roleName, uid] of [
    ['viewer', viewerUserId],
    ['operator', assignedUserId],
    ['scheduler', schedUserId],
    ['manager', mgr1Id],
  ] as const) {
    await assertBlockedSql(
      uid,
      `insert into user_profiles (id, organization_id, full_name, role, is_active) values ($1, $2, 'Escalated', 'admin', true)`,
      [orphanUserId, orgId],
      `${roleName} inserting admin user_profiles row`,
    );
  }

  await runAs(adminId, async () => {
    const ins = await db.query(
      `insert into user_profiles (id, organization_id, full_name, role, is_active) values ($1, $2, 'Approved Orphan', 'viewer', false)`,
      [orphanUserId, orgId],
    );
    assert.equal(ins.affectedRows, 1, 'admin can insert user_profiles row');
  });

  // 26b. daily_activities: lock created_at for everyone, lock activity_date for non-admins, and limit scheduler to verify/flag/hold
  await setAuthUid(db, null);
  const opAct26Res = await runAs(
    assignedUserId,
    () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, created_at, is_sample)
         values ($1, $2, $3, 'pump_monitoring', '2026-11-28', '2026-11-28T01:00:00Z', false) returning id`,
        [orgId, assignedUserId, opId],
      ),
    true,
  );
  const opAct26Id = opAct26Res.rows[0].id;

  // Operator cannot backdate activity_date after submission
  await assert.rejects(
    () =>
      runAs(assignedUserId, () =>
        db.query(`update daily_activities set activity_date = '2026-11-18' where id = $1`, [opAct26Id]),
      ),
    /Only admins can change activity_date after submission/i,
  );

  // Operator cannot alter created_at (remains locked while non-date edits succeed)
  await runAs(assignedUserId, async () => {
    const res = await db.query<{ same_created: boolean; notes: string | null }>(
      `update daily_activities set created_at = '2020-01-01T00:00:00Z', notes = 'op ok'
       where id = $1
       returning (created_at = '2026-11-28T01:00:00Z'::timestamptz) as same_created, notes`,
      [opAct26Id],
    );
    assert.equal(res.rows[0]?.same_created, true, 'created_at must remain locked for operators');
    assert.equal(res.rows[0]?.notes, 'op ok');
  });

  // Admin can fix activity_date while created_at stays locked
  await runAs(adminId, async () => {
    const res = await db.query<{ activity_date: string; same_created: boolean }>(
      `update daily_activities set activity_date = '2026-11-27', created_at = '2020-01-01T00:00:00Z'
       where id = $1
       returning activity_date::text, (created_at = '2026-11-28T01:00:00Z'::timestamptz) as same_created`,
      [opAct26Id],
    );
    assert.equal(res.rows[0]?.activity_date, '2026-11-27');
    assert.equal(res.rows[0]?.same_created, true, 'created_at must remain locked even for admins');
  });

  // Scheduler can verify/flag/photo_hold real activities, but cannot insert, delete, or edit log content/dates
  await assertBlockedSql(
    schedUserId,
    `insert into daily_activities (organization_id, logged_by, activity_type, is_sample) values ($1, $2, 'pump_monitoring', false)`,
    [orgId, schedUserId],
    'scheduler insert real daily_activities',
  );
  await assertBlockedSql(
    schedUserId,
    `update daily_activities set notes = 'scheduler rewrite' where id = $1`,
    [opAct26Id],
    'scheduler edit real daily_activities notes',
  );
  await assertBlockedSql(
    schedUserId,
    `update daily_activities set activity_date = '2026-11-01' where id = $1`,
    [opAct26Id],
    'scheduler backdate daily_activities',
  );
  await assertBlockedSql(
    schedUserId,
    `delete from daily_activities where id = $1`,
    [opAct26Id],
    'scheduler delete real daily_activities',
  );
  await runAs(schedUserId, async () => {
    const ver = await db.query(
      `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), photo_hold = true where id = $1`,
      [opAct26Id, schedUserId],
    );
    assert.equal(ver.affectedRows, 1, 'scheduler can verify & photo_hold real activity');
  });

  // Manager cannot insert real daily_activities; viewer has zero write access
  await assertBlockedSql(
    mgr1Id,
    `insert into daily_activities (organization_id, logged_by, activity_type, is_sample) values ($1, $2, 'pump_monitoring', false)`,
    [orgId, mgr1Id],
    'manager insert real daily_activities',
  );
  await assertBlockedSql(
    viewerUserId,
    `insert into daily_activities (organization_id, logged_by, activity_type, is_sample) values ($1, $2, 'pump_monitoring', false)`,
    [orgId, viewerUserId],
    'viewer insert daily_activities',
  );
  await assertBlockedSql(
    viewerUserId,
    `update daily_activities set notes = 'viewer tamper' where id = $1`,
    [opAct26Id],
    'viewer update daily_activities',
  );

  // 26c. job_orders full role matrix: admin=full, operator=real update status only, manager=sample only, scheduler/viewer=read/none
  const jo26Res = await runAs(
    adminId,
    () =>
      db.query<{ id: string }>(
        `insert into job_orders (organization_id, jo_number, title, assigned_operator_ids, created_by, is_sample)
         values ($1, 'AUTO', 'Matrix JO 043', array[$2]::uuid[], $3, false) returning id`,
        [orgId, opId, adminId],
      ),
    true,
  );
  const jo26Id = jo26Res.rows[0].id;

  for (const [roleName, uid] of [
    ['scheduler', schedUserId],
    ['manager', mgr1Id],
    ['operator', assignedUserId],
    ['viewer', viewerUserId],
  ] as const) {
    await assertBlockedSql(
      uid,
      `insert into job_orders (organization_id, jo_number, title, created_by, is_sample) values ($1, 'AUTO', 'Bad JO', $2, false)`,
      [orgId, uid],
      `${roleName} insert real job_orders`,
    );
    await assertBlockedSql(
      uid,
      `delete from job_orders where id = $1`,
      [jo26Id],
      `${roleName} delete real job_orders`,
    );
  }
  for (const [roleName, uid] of [
    ['scheduler', schedUserId],
    ['manager', mgr1Id],
    ['viewer', viewerUserId],
  ] as const) {
    await assertBlockedSql(
      uid,
      `update job_orders set title = 'Rewrite' where id = $1`,
      [jo26Id],
      `${roleName} update real job_orders title`,
    );
    await assertBlockedSql(
      uid,
      `update job_orders set status = 'completed' where id = $1`,
      [jo26Id],
      `${roleName} complete real job_orders`,
    );
  }
  await runAs(assignedUserId, async () => {
    const res = await db.query(`update job_orders set status = 'submitted' where id = $1`, [jo26Id]);
    assert.equal(res.affectedRows, 1, 'assigned operator can submit real JO for verification');
  });
  await assertBlockedSql(
    assignedUserId,
    `update job_orders set deadline = now() where id = $1`,
    [jo26Id],
    'operator update job_orders deadline',
  );
  await runAs(mgr1Id, async () => {
    const ins = await db.query<{ id: string }>(
      `insert into job_orders (organization_id, jo_number, title, created_by, is_sample) values ($1, 'AUTO', 'Sample Matrix JO', $2, true) returning id`,
      [orgId, mgr1Id],
    );
    assert.equal(ins.affectedRows, 1, 'manager can create sample JO');
  });

  // 26d. shift_handovers & accomplishment_reports full role matrix
  const ho26Res = await runAs(
    adminId,
    () =>
      db.query<{ id: string }>(
        `insert into shift_handovers (organization_id, summary, created_by, is_sample)
         values ($1, 'Matrix Handover 043', $2, false) returning id`,
        [orgId, adminId],
      ),
    true,
  );
  const ho26Id = ho26Res.rows[0].id;
  const rep26Res = await runAs(
    assignedUserId,
    () =>
      db.query<{ id: string }>(
        `insert into accomplishment_reports (organization_id, report_date, submitted_by, assigned_head_id, status, is_sample)
         values ($1, '2026-11-28', $2, $3, 'submitted', false) returning id`,
        [orgId, assignedUserId, mgr1Id],
      ),
    true,
  );
  const rep26Id = rep26Res.rows[0].id;

  // Scheduler & viewer & manager cannot insert real handovers/reports; scheduler & viewer cannot update/delete either
  for (const [roleName, uid] of [
    ['scheduler', schedUserId],
    ['manager', mgr1Id],
    ['viewer', viewerUserId],
  ] as const) {
    await assertBlockedSql(
      uid,
      `insert into shift_handovers (organization_id, summary, created_by, is_sample) values ($1, 'Bad HO', $2, false)`,
      [orgId, uid],
      `${roleName} insert real shift_handovers`,
    );
    await assertBlockedSql(
      uid,
      `insert into accomplishment_reports (organization_id, report_date, submitted_by, status, is_sample) values ($1, '2026-11-28', $2, 'draft', false)`,
      [orgId, uid],
      `${roleName} insert real accomplishment_reports`,
    );
  }
  for (const [roleName, uid] of [
    ['scheduler', schedUserId],
    ['viewer', viewerUserId],
  ] as const) {
    await assertBlockedSql(uid, `update shift_handovers set summary = 'Tamper' where id = $1`, [ho26Id], `${roleName} update handover`);
    await assertBlockedSql(uid, `delete from shift_handovers where id = $1`, [ho26Id], `${roleName} delete handover`);
    await assertBlockedSql(uid, `update accomplishment_reports set status = 'checked' where id = $1`, [rep26Id], `${roleName} check report`);
    await assertBlockedSql(uid, `delete from accomplishment_reports where id = $1`, [rep26Id], `${roleName} delete report`);
  }

  // Clean up committed section-26 rows
  await runAs(
    adminId,
    async () => {
      await db.query(`delete from daily_activities where id = $1`, [opAct26Id]);
      await db.query(`delete from job_orders where id = $1`, [jo26Id]);
      await db.query(`delete from shift_handovers where id = $1`, [ho26Id]);
      await db.query(`delete from accomplishment_reports where id = $1`, [rep26Id]);
    },
    true,
  );

  // Re-running 043 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql43);

  // 26b. 044 route_bases shared multi-base starting points, constraints, and RLS
  let paviaBaseId = '';
  let wakeBaseId = '';
  await runAs(
    adminId,
    async () => {
      const b1 = await db.query<{ id: string }>(
        `insert into route_bases (organization_id, name, lat, lng, is_default, operator_ids, sort_order)
         values ($1, 'Pavia Plant', 10.7751, 122.5432, true, array[$2]::uuid[], 0)
         returning id`,
        [orgId, opId],
      );
      paviaBaseId = b1.rows[0].id;

      const b2 = await db.query<{ id: string }>(
        `insert into route_bases (organization_id, name, lat, lng, is_default, operator_ids, sort_order)
         values ($1, 'Wakeboard Plant', 10.761, 122.518, false, array[$2]::uuid[], 1)
         returning id`,
        [orgId, subOpId],
      );
      wakeBaseId = b2.rows[0].id;
    },
    true,
  );

  // Second default base in the same org is rejected by partial unique index
  await assert.rejects(
    () =>
      runAs(adminId, () =>
        db.query(
          `insert into route_bases (organization_id, name, lat, lng, is_default)
           values ($1, 'Extra Default', 10.75, 122.52, true)`,
          [orgId],
        ),
      ),
    /duplicate key|route_bases_org_default_uidx/i,
  );

  // Nonexistent / cross-org operator in operator_ids is rejected by trigger
  await assert.rejects(
    () =>
      runAs(adminId, () =>
        db.query(
          `insert into route_bases (organization_id, name, lat, lng, operator_ids)
           values ($1, 'Invalid Ops Base', 10.75, 122.52, array['99999999-9999-4999-8999-999999999999']::uuid[])`,
          [orgId],
        ),
      ),
    /does not belong to this organization/i,
  );

  // Operator can read org route_bases, but cannot insert
  await runAs(subUserId, async () => {
    const opReadBases = await db.query<{ name: string }>(
      `select name from route_bases where organization_id = $1 order by sort_order`,
      [orgId],
    );
    assert.deepEqual(
      opReadBases.rows.map((r) => r.name),
      ['Pavia Plant', 'Wakeboard Plant'],
    );
  });
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into route_bases (organization_id, name, lat, lng) values ($1, 'Unauthorized Base', 10.7, 122.5)`,
          [orgId],
        ),
      ),
    /row-level security policy/i,
  );

  // Admin can update and clean up bases
  await runAs(
    adminId,
    async () => {
      const upd = await db.query(
        `update route_bases set name = 'Wakeboard Base' where id = $1`,
        [wakeBaseId],
      );
      assert.equal(upd.rowCount, 1);
      await db.query(`delete from route_bases where id in ($1, $2)`, [paviaBaseId, wakeBaseId]);
    },
    true,
  );


  ctx.viewerUserId = viewerUserId;
}
