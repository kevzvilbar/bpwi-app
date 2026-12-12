import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function runPmLocationsRoutesAndGensets(ctx: SqlIntegrationContext) {
  const { db, adminId, mgr1Id, orgId, opId, org2Id, foreignOpId } = ctx;
  // 12. 024–025 PM actual performers: unlisted active operator can close open task as done
  //     ONLY when crediting themselves; done tasks cannot be reopened or modified by operators.
  const pmPolicy = await db.query<{ qual: string | null; with_check: string | null }>(
    `select qual, with_check from pg_policies where schemaname = 'public' and tablename = 'pm_tasks' and policyname = 'pm_tasks operator close'`,
  );
  assert.equal(pmPolicy.rows.length, 1);
  assert.ok(!(pmPolicy.rows[0].qual ?? '').includes('assigned_operator_ids'));
  assert.match(pmPolicy.rows[0].qual ?? '', /done/i);
  assert.match(pmPolicy.rows[0].with_check ?? '', /completed_by_operator_ids/);
  assert.match(pmPolicy.rows[0].with_check ?? '', /assigned_operator_ids/);

  await db.exec(`
    grant usage on schema public to authenticated;
    grant select, update on pm_tasks to authenticated;
    grant execute on function current_org(), current_role_name(), current_operator_id() to authenticated;
  `);

  const subUserId = '44444444-4444-4444-8444-444444444444';
  const assignedUserId = '55555555-5555-4555-8555-555555555555';
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, 'subop@bpwi.test', $2::jsonb, $3::jsonb)`,
    [subUserId, JSON.stringify({ full_name: 'Substitute Op' }), JSON.stringify({ organization_id: orgId })],
  );
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, 'assignedop@bpwi.test', $2::jsonb, $3::jsonb)`,
    [assignedUserId, JSON.stringify({ full_name: 'Op One' }), JSON.stringify({ organization_id: orgId })],
  );
  const subOpRes = await db.query<{ id: string }>(
    `insert into operators (organization_id, full_name) values ($1, 'Substitute Op') returning id`,
    [orgId],
  );
  const subOpId = subOpRes.rows[0].id;
  await db.query(`update user_profiles set role = 'operator', is_active = true, operator_id = $2 where id = $1`, [
    subUserId,
    subOpId,
  ]);
  await db.query(`update user_profiles set role = 'operator', is_active = true, operator_id = $2 where id = $1`, [
    assignedUserId,
    opId,
  ]);

  await setAuthUid(db, adminId);
  const pmTaskRes = await db.query<{ id: string }>(
    `insert into pm_tasks (organization_id, activity_type, title, scheduled_date, assigned_operator_ids, status)
     values ($1, 'FLUSH', 'Line Flushing', '2026-12-15', array[$2]::uuid[], 'planned') returning id`,
    [orgId, opId],
  );
  const pmTaskId = pmTaskRes.rows[0].id;

  // 12a. Assigned operator CAN update open task status (planned -> postponed -> planned) under ROLE authenticated
  await setAuthUid(db, assignedUserId);
  await db.exec('begin; set local role authenticated;');
  const postponed = await db.query<{ status: string }>(
    `update pm_tasks set status = 'postponed', completed_by_operator_ids = '{}' where id = $1 returning status::text`,
    [pmTaskId],
  );
  assert.equal(postponed.rowCount, 1);
  assert.equal(postponed.rows[0]?.status, 'postponed');
  const replanned = await db.query<{ status: string }>(
    `update pm_tasks set status = 'planned', completed_by_operator_ids = '{}' where id = $1 returning status::text`,
    [pmTaskId],
  );
  assert.equal(replanned.rowCount, 1);
  await db.exec('commit;');

  // 12b. Unlisted substitute CANNOT postpone open task (RLS blocks + trigger blocks)
  await setAuthUid(db, subUserId);
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () => db.query(`update pm_tasks set status = 'postponed' where id = $1`, [pmTaskId]),
    /Unlisted operators may only close open PM tasks as done|row-level security policy/i,
  );
  await db.exec('rollback;');

  // 12c. Unlisted substitute CANNOT close open task without including themselves in completed_by_operator_ids
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () =>
      db.query(
        `update pm_tasks set status = 'done', completed_at = '2026-12-15', completed_by_operator_ids = array[$2]::uuid[] where id = $1`,
        [pmTaskId, opId],
      ),
    /must be included in completed_by_operator_ids|row-level security policy/i,
  );
  await db.exec('rollback;');

  // 12d. Unlisted substitute CAN close open task as 'done' when including themselves in completed_by_operator_ids
  await db.exec('begin; set local role authenticated;');
  const subClose = await db.query<{ id: string }>(
    `update pm_tasks
     set status = 'done', completed_at = '2026-12-15', remarks = 'Covered by substitute', completed_by_operator_ids = array[$2]::uuid[]
     where id = $1 returning id`,
    [pmTaskId, subOpId],
  );
  assert.equal(subClose.rowCount, 1);
  await db.exec('commit;');

  const updatedPm = await db.query<{ assigned: string[]; performed: string[]; status: string }>(
    `select assigned_operator_ids as assigned, completed_by_operator_ids as performed, status::text from pm_tasks where id = $1`,
    [pmTaskId],
  );
  assert.equal(updatedPm.rows[0]?.status, 'done');
  assert.deepEqual(updatedPm.rows[0]?.assigned, [opId]);
  assert.deepEqual(updatedPm.rows[0]?.performed, [subOpId]);

  // 12e. Neither substitute nor planned assignee can reopen a done task or edit performers under ROLE authenticated (0 rows via USING) or trigger
  await db.exec('begin; set local role authenticated;');
  const subReopenRls = await db.query<{ id: string }>(
    `update pm_tasks set status = 'planned', completed_by_operator_ids = '{}' where id = $1 returning id`,
    [pmTaskId],
  );
  assert.equal(subReopenRls.rowCount, 0);
  await db.exec('rollback;');

  await setAuthUid(db, assignedUserId);
  await db.exec('begin; set local role authenticated;');
  const assigneeReopenRls = await db.query<{ id: string }>(
    `update pm_tasks set status = 'planned', completed_by_operator_ids = '{}' where id = $1 returning id`,
    [pmTaskId],
  );
  assert.equal(assigneeReopenRls.rowCount, 0);
  await db.exec('rollback;');

  await assert.rejects(
    () => db.query(`update pm_tasks set status = 'planned', completed_by_operator_ids = '{}' where id = $1`, [pmTaskId]),
    /Operators cannot reopen or modify completed PM tasks/i,
  );
  await assert.rejects(
    () => db.query(`update pm_tasks set completed_by_operator_ids = array[$2]::uuid[] where id = $1`, [pmTaskId, opId]),
    /Operators cannot reopen or modify completed PM tasks/i,
  );

  // 12f. Operator cannot tamper with planned assigned_operator_ids or insert cross-org performers
  await setAuthUid(db, subUserId);
  await assert.rejects(
    () => db.query(`update pm_tasks set assigned_operator_ids = array[$2]::uuid[] where id = $1`, [pmTaskId, subOpId]),
    /may only update status, completed_at, remarks, and completed_by_operator_ids/i,
  );
  await assert.rejects(
    () => db.query(`update pm_tasks set completed_by_operator_ids = array[$2]::uuid[] where id = $1`, [pmTaskId, foreignOpId]),
    /does not belong to this organization/i,
  );

  // 12g. Admin CAN still reopen a completed task and adjust actual performers
  await setAuthUid(db, adminId);
  await db.query(`update pm_tasks set status = 'planned', completed_at = null, completed_by_operator_ids = '{}' where id = $1`, [
    pmTaskId,
  ]);
  const adminReopened = await db.query<{ status: string }>(`select status::text from pm_tasks where id = $1`, [pmTaskId]);
  assert.equal(adminReopened.rows[0]?.status, 'planned');

  // 13. 027 PM Locations catalog: backfill, case-insensitive uniqueness & operator read-only RLS
  await db.query(
    `update pm_tasks set locations = array['Pavia Plant', 'Custom Site X'] where id = $1`,
    [pmTaskId],
  );
  const sql27 = fs.readFileSync(path.join(MIGRATIONS_DIR, '027_pm_locations.sql'), 'utf8');
  await db.exec(sql27);

  const backfilled = await db.query<{ name: string }>(
    `select name from pm_locations where organization_id = $1 order by name`,
    [orgId],
  );
  assert.deepEqual(
    backfilled.rows.map((r) => r.name),
    ['Custom Site X', 'Pavia Plant', 'Pump A', 'Valve 1', 'Zone 1'],
  );

  // Case-insensitive unique index prevents duplicate casing
  await assert.rejects(
    () => db.query(`insert into pm_locations (organization_id, name) values ($1, '  pavia plant  ')`, [orgId]),
    /duplicate key|pm_locations_org_name_lower_uidx/i,
  );

  // Operator can read org pm_locations, but cannot insert or delete
  await setAuthUid(db, subUserId);
  await db.exec('begin; set local role authenticated;');
  const opReadLocs = await db.query<{ name: string }>(
    `select name from pm_locations where organization_id = $1`,
    [orgId],
  );
  assert.equal(opReadLocs.rowCount, 5);
  await assert.rejects(
    () => db.query(`insert into pm_locations (organization_id, name) values ($1, 'Unauthorized Site')`, [orgId]),
    /row-level security policy/i,
  );
  await db.exec('rollback;');

  // Admin can insert and delete saved PM locations
  await setAuthUid(db, adminId);
  await db.exec('begin; set local role authenticated;');
  const adminIns = await db.query<{ id: string }>(
    `insert into pm_locations (organization_id, name, sort_order) values ($1, 'Wakeboard Plant', 10) returning id`,
    [orgId],
  );
  assert.equal(adminIns.rowCount, 1);
  const adminDel = await db.query(
    `delete from pm_locations where id = $1`,
    [adminIns.rows[0].id],
  );
  assert.equal(adminDel.rowCount, 1);
  await db.exec('commit;');

  // 14. 028 Shared route compute cache/rate-limit RPCs & PM substitute colleague-credit guard
  const colleagueOpRes = await db.query<{ id: string }>(
    `insert into operators (organization_id, full_name) values ($1, 'Unrelated Colleague') returning id`,
    [orgId],
  );
  const colleagueOpId = colleagueOpRes.rows[0].id;

  // Reset pmTaskId open with opId as planned assignee
  await db.query(
    `update pm_tasks set status = 'planned', completed_at = null, completed_by_operator_ids = '{}' where id = $1`,
    [pmTaskId],
  );

  // 14a. Substitute operator closing open task CANNOT credit an unrelated unlisted colleague
  await setAuthUid(db, subUserId);
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () =>
      db.query(
        `update pm_tasks set status = 'done', completed_at = '2026-12-15', completed_by_operator_ids = array[$2, $3]::uuid[] where id = $1`,
        [pmTaskId, subOpId, colleagueOpId],
      ),
    /only credit themselves and the originally assigned operators|row-level security policy/i,
  );
  await db.exec('rollback;');

  // 14b. Substitute operator CAN close crediting self + originally assigned operator
  await db.exec('begin; set local role authenticated;');
  const subPlusPlanned = await db.query<{ id: string }>(
    `update pm_tasks set status = 'done', completed_at = '2026-12-15', completed_by_operator_ids = array[$2, $3]::uuid[] where id = $1 returning id`,
    [pmTaskId, subOpId, opId],
  );
  assert.equal(subPlusPlanned.rowCount, 1);
  await db.exec('commit;');

  // 14c. Admin can still reset & credit any org operator
  await setAuthUid(db, adminId);
  await db.query(
    `update pm_tasks set status = 'done', completed_at = '2026-12-15', completed_by_operator_ids = array[$2]::uuid[] where id = $1`,
    [pmTaskId, colleagueOpId],
  );

  // 14d. 029 Hardening: authenticated users CANNOT execute any route cache/rate-limit RPCs or access raw tables
  await setAuthUid(db, subUserId);
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () => db.query(`select * from check_route_compute_rate_limit($1::uuid, 'upstream')`, [subUserId]),
    /permission denied/i,
  );
  await db.exec('rollback;');

  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () =>
      db.query(`select set_route_compute_cache($1::uuid, 'poison-key', '[]'::jsonb, '[]'::jsonb)`, [orgId]),
    /permission denied/i,
  );
  await db.exec('rollback;');

  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () => db.query(`select * from get_route_compute_cache($1::uuid, 'k-test-1')`, [orgId]),
    /permission denied/i,
  );
  await db.exec('rollback;');

  await db.exec('begin; set local role authenticated;');
  await assert.rejects(() => db.query(`select * from route_compute_cache`), /permission denied/i);
  await db.exec('rollback;');

  await db.exec('begin; set local role authenticated;');
  await assert.rejects(() => db.query(`select * from route_compute_rate_hits`), /permission denied/i);
  await db.exec('rollback;');

  // 14e. 029 Hardening: service_role enforces org-isolated cache, size caps, fixed rate limits, and periodic cleanup
  await setAuthUid(db, null);
  await db.exec('begin; set local role service_role;');
  await db.query(
    `select set_route_compute_cache($1::uuid, 'k-test-1', $2::jsonb, $3::jsonb)`,
    [orgId, JSON.stringify([{ distanceMeters: 1200, durationSeconds: 95 }]), JSON.stringify(['abcPolyline'])],
  );

  // Org 2 cannot see Org 1's cached route even with identical cache_key
  const crossOrgCache = await db.query(
    `select * from get_route_compute_cache($1::uuid, 'k-test-1')`,
    [org2Id],
  );
  assert.equal(crossOrgCache.rowCount, 0);

  const ownOrgCache = await db.query<{
    routed_legs: Array<{ distanceMeters: number; durationSeconds: number }>;
    encoded_polylines: string[];
  }>(`select * from get_route_compute_cache($1::uuid, 'k-test-1')`, [orgId]);
  assert.deepEqual(ownOrgCache.rows[0]?.routed_legs, [{ distanceMeters: 1200, durationSeconds: 95 }]);
  assert.deepEqual(ownOrgCache.rows[0]?.encoded_polylines, ['abcPolyline']);

  // Fixed upstream limit (20 per 5 min) cannot be overridden by caller
  for (let i = 0; i < 20; i += 1) {
    const okHit = await db.query<{ allowed: boolean; remaining: number }>(
      `select * from check_route_compute_rate_limit($1::uuid, 'upstream')`,
      [subUserId],
    );
    assert.equal(okHit.rows[0]?.allowed, true);
    assert.equal(okHit.rows[0]?.remaining, 19 - i);
  }
  const blocked21st = await db.query<{ allowed: boolean; remaining: number; retry_after_seconds: number }>(
    `select * from check_route_compute_rate_limit($1::uuid, 'upstream')`,
    [subUserId],
  );
  assert.equal(blocked21st.rows[0]?.allowed, false);
  assert.ok((blocked21st.rows[0]?.retry_after_seconds ?? 0) >= 1);
  await db.exec('commit;');

  // Payload element/byte caps reject oversized route arrays
  const oversizedLegs = JSON.stringify(
    Array.from({ length: 65 }, () => ({ distanceMeters: 100, durationSeconds: 10 })),
  );
  await db.exec('begin; set local role service_role;');
  await assert.rejects(
    () => db.query(`select set_route_compute_cache($1::uuid, 'oversized', $2::jsonb, '[]'::jsonb)`, [orgId, oversizedLegs]),
    /exceeds size or element bounds/i,
  );
  await db.exec('rollback;');

  // Periodic cleanup sweeps stale hits from inactive users and expired cache rows
  await db.query(
    `insert into route_compute_rate_hits (user_id, bucket, created_at) values ($1, 'total', now() - interval '10 minutes')`,
    [mgr1Id],
  );
  await db.query(
    `insert into route_compute_cache (organization_id, cache_key, routed_legs, encoded_polylines, expires_at)
     values ($1, 'expired-key', '[]'::jsonb, '[]'::jsonb, now() - interval '1 minute')`,
    [orgId],
  );
  await db.exec('begin; set local role service_role;');
  const sweepRes = await db.query<{ purged_cache_rows: number; purged_rate_hits: number }>(
    `select * from purge_expired_route_compute_state()`,
  );
  assert.equal(sweepRes.rows[0]?.purged_cache_rows, 1);
  assert.equal(sweepRes.rows[0]?.purged_rate_hits, 1);
  await db.exec('commit;');

  // Re-running 029 migration is idempotent
  const sql29 = fs.readFileSync(path.join(MIGRATIONS_DIR, '029_harden_route_compute_store.sql'), 'utf8');
  await db.exec(sql29);

  // 15. 030 Sign-up lockdown & user_profiles audit trigger + 031 audit_logs org scoping
  await setAuthUid(db, adminId);
  await db.query(`update user_profiles set role = 'scheduler', can_approve = true where id = $1`, [mgr1Id]);
  const profAudit = await db.query<{
    organization_id: string | null;
    action: string;
    old_role: string;
    new_role: string;
    new_can_approve: boolean;
  }>(
    `select organization_id, action, old_value->>'role' as old_role, new_value->>'role' as new_role, (new_value->>'can_approve')::boolean as new_can_approve
     from audit_logs
     where table_name = 'user_profiles' and record_id = $1 and action = 'UPDATE'
     order by id desc limit 1`,
    [mgr1Id],
  );
  assert.equal(profAudit.rows[0]?.organization_id, orgId);
  assert.equal(profAudit.rows[0]?.action, 'UPDATE');
  assert.equal(profAudit.rows[0]?.old_role, 'manager');
  assert.equal(profAudit.rows[0]?.new_role, 'scheduler');
  assert.equal(profAudit.rows[0]?.new_can_approve, true);

  // Multi-org: uninvited user creation fails instead of defaulting to org limit 1
  const uninvitedId = '66666666-6666-4666-8666-666666666666';
  await assert.rejects(
    () =>
      db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'stray@example.com', '{}'::jsonb)`, [
        uninvitedId,
      ]),
    /Multiple organizations exist; new users must be invited with an organization_id/i,
  );

  // Multi-org: invited user creation routes into the invited organization as inactive viewer
  const invitedId = '77777777-7777-4777-8777-777777777777';
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, 'invited@org2.test', $2::jsonb, $3::jsonb)`,
    [invitedId, JSON.stringify({ full_name: 'Invited User' }), JSON.stringify({ organization_id: org2Id })],
  );
  const invitedProf = await db.query<{ organization_id: string; role: string; is_active: boolean }>(
    `select organization_id, role::text, is_active from user_profiles where id = $1`,
    [invitedId],
  );
  assert.deepEqual(invitedProf.rows[0], { organization_id: org2Id, role: 'viewer', is_active: false });

  // 031: Promote invited user to admin of org2 (creates org2 audit_logs row) & verify cross-org audit_logs RLS isolation
  await db.query(`update user_profiles set role = 'admin', is_active = true where id = $1`, [invitedId]);

  await setAuthUid(db, invitedId);
  await db.exec('begin; set local role authenticated;');
  const org2SeesOrg1Audit = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from audit_logs where organization_id = $1`,
    [orgId],
  );
  const org2SeesOwnAudit = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from audit_logs where organization_id = $1`,
    [org2Id],
  );
  await db.exec('commit;');
  assert.equal(org2SeesOrg1Audit.rows[0]?.cnt, 0);
  assert.ok((org2SeesOwnAudit.rows[0]?.cnt ?? 0) >= 1);

  await setAuthUid(db, adminId);
  await db.exec('begin; set local role authenticated;');
  const org1SeesOrg2Audit = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from audit_logs where organization_id = $1`,
    [org2Id],
  );
  const org1SeesOwnAudit = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from audit_logs where organization_id = $1`,
    [orgId],
  );
  await db.exec('commit;');
  assert.equal(org1SeesOrg2Audit.rows[0]?.cnt, 0);
  assert.ok((org1SeesOwnAudit.rows[0]?.cnt ?? 0) >= 1);

  // Re-running 031 migration is idempotent
  const sql31 = fs.readFileSync(path.join(MIGRATIONS_DIR, '031_scope_audit_logs_and_signup_controls.sql'), 'utf8');
  await db.exec(sql31);

  // Single-org email domain allowlist enforcement
  await db.query(`delete from organizations where id = $1`, [org2Id]);
  await db.query(`update organizations set allowed_signup_domains = array['bpwaterworks.com'] where id = $1`, [orgId]);

  const badDomainId = '88888888-8888-4888-8888-888888888888';
  await assert.rejects(
    () =>
      db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'outsider@gmail.com', '{}'::jsonb)`, [
        badDomainId,
      ]),
    /Sign-up restricted to approved email domains/i,
  );

  const goodDomainId = '99999999-9999-4999-8999-999999999999';
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'staff@bpwaterworks.com', $2::jsonb)`,
    [goodDomainId, JSON.stringify({ full_name: 'Approved Domain User' })],
  );
  const goodProf = await db.query<{ organization_id: string; role: string; is_active: boolean }>(
    `select organization_id, role::text, is_active from user_profiles where id = $1`,
    [goodDomainId],
  );
  assert.deepEqual(goodProf.rows[0], { organization_id: orgId, role: 'viewer', is_active: false });

  // Re-running 032 migration is idempotent
  const sql32 = fs.readFileSync(path.join(MIGRATIONS_DIR, '032_lock_down_first_admin_bootstrap.sql'), 'utf8');
  await db.exec(sql32);

  // 16. 033 Genset registry: single active genset per location & transfer logging
  await setAuthUid(db, adminId);
  const gs1Res = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, kva_rating, status, current_location)
     values ($1, 'GS-01', '100 kVA', 'active', 'Well 4 BAR') returning id`,
    [orgId],
  );
  const gs1Id = gs1Res.rows[0].id;

  // Duplicate active genset on same normalized site fails via gensets_org_active_location_uidx or 055 facility-root guard
  await assert.rejects(
    () =>
      db.query(
        `insert into gensets (organization_id, control_no, status, current_location)
         values ($1, 'GS-02', 'active', '  well 4 bar ')`,
        [orgId],
      ),
    /gensets_org_active_location_uidx|duplicate key|already has 1 active genset/i,
  );

  // Relocating GS-01 logs transfer history and frees Well 4 BAR for GS-02
  await db.query(`update gensets set current_location = 'Well 6 PR2' where id = $1`, [gs1Id]);
  const trRes = await db.query<{ from_location: string; to_location: string }>(
    `select from_location, to_location from genset_transfers where genset_id = $1`,
    [gs1Id],
  );
  assert.deepEqual(trRes.rows[0], { from_location: 'Well 4 BAR', to_location: 'Well 6 PR2' });

  await db.query(
    `insert into gensets (organization_id, control_no, status, current_location)
     values ($1, 'GS-02', 'active', 'Well 4 BAR')`,
    [orgId],
  );

  const sql33 = fs.readFileSync(path.join(MIGRATIONS_DIR, '033_genset_registry.sql'), 'utf8');
  await db.exec(sql33);


  ctx.subUserId = subUserId;
  ctx.assignedUserId = assignedUserId;
  ctx.subOpId = subOpId;
}

export async function runSamplesAndDeptHeads(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, mgrApproverId, orgId } = ctx;
  // 17. 034 24h auto-expiring sample logs across all 4 tables
  // Re-apply 034 so its sample-skipping log_audit() is active after line 1034's 031 idempotency re-run
  const sql34 = fs.readFileSync(path.join(MIGRATIONS_DIR, '034_sample_logs.sql'), 'utf8');
  await db.exec(sql34);
  // Restore mgr1Id to 'manager' (line 960 flipped it to 'scheduler' for the user_profiles audit test)
  await setAuthUid(db, adminId);
  await db.query(`update user_profiles set role = 'manager' where id = $1`, [mgr1Id]);
  // Manager non-sample daily_activities insert must be denied; manager sample insert succeeds
  await setAuthUid(db, mgr1Id);
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () =>
      db.query(
        `insert into daily_activities (organization_id, logged_by, activity_type, is_sample)
         values ($1, $2, 'pump_monitoring', false)`,
        [orgId, mgr1Id],
      ),
    /row-level security|Department heads can only create sample logs/i,
  );
  await db.exec('rollback;');

  await db.exec('begin; set local role authenticated;');
  const sampleActRes = await db.query<{ id: string; is_sample: boolean; sample_expires_at: string | null }>(
    `insert into daily_activities (organization_id, logged_by, activity_type, is_sample)
     values ($1, $2, 'pump_monitoring', true)
     returning id, is_sample, sample_expires_at::text`,
    [orgId, mgr1Id],
  );
  await db.exec('commit;');
  const sampleActId = sampleActRes.rows[0].id;
  assert.equal(sampleActRes.rows[0].is_sample, true);
  assert.ok(sampleActRes.rows[0].sample_expires_at);

  // Sample row must NOT create audit_logs rows
  const sampleAudit = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from audit_logs where record_id = $1`,
    [sampleActId],
  );
  assert.equal(sampleAudit.rows[0]?.cnt, 0);

  // Immutable sample flag/expiry on update
  await assert.rejects(
    () => db.query(`update daily_activities set is_sample = false where id = $1`, [sampleActId]),
    /Sample flag and expiry cannot be modified/i,
  );

  // Visibility: creator (mgr1Id) and admin (adminId) see active sample; another manager (mgrApproverId) sees 0
  await setAuthUid(db, mgr1Id);
  await db.exec('begin; set local role authenticated;');
  const creatorSee = await db.query<{ cnt: number }>(`select count(*)::int as cnt from daily_activities where id = $1`, [sampleActId]);
  await db.exec('commit;');
  assert.equal(creatorSee.rows[0]?.cnt, 1);

  await setAuthUid(db, adminId);
  await db.exec('begin; set local role authenticated;');
  const adminSee = await db.query<{ cnt: number }>(`select count(*)::int as cnt from daily_activities where id = $1`, [sampleActId]);
  await db.exec('commit;');
  assert.equal(adminSee.rows[0]?.cnt, 1);

  await setAuthUid(db, mgrApproverId);
  await db.exec('begin; set local role authenticated;');
  const otherMgrSee = await db.query<{ cnt: number }>(`select count(*)::int as cnt from daily_activities where id = $1`, [sampleActId]);
  await db.exec('commit;');
  assert.equal(otherMgrSee.rows[0]?.cnt, 0);

  // Sample job orders get SAMPLE-JO-YYYYMM-001 without consuming real JO-YYYYMM-001 sequence
  await setAuthUid(db, mgr1Id);
  const sampleJoRes = await db.query<{ id: string; jo_number: string }>(
    `insert into job_orders (organization_id, jo_number, title, created_by, is_sample)
     values ($1, 'AUTO', 'Sample JO', $2, true) returning id, jo_number`,
    [orgId, mgr1Id],
  );
  assert.match(sampleJoRes.rows[0].jo_number, /^SAMPLE-JO-\d{6}-001$/);

  await setAuthUid(db, adminId);
  const realJoRes = await db.query<{ id: string; jo_number: string }>(
    `insert into job_orders (organization_id, jo_number, title, created_by, is_sample)
     values ($1, 'AUTO', 'Real JO', $2, false) returning id, jo_number`,
    [orgId, adminId],
  );
  assert.match(realJoRes.rows[0].jo_number, /^JO-\d{6}-001$/);
  await setAuthUid(db, mgr1Id);

  // Sample handover & sample accomplishment report (verify 0 notifications fired on sample report)
  const sampleHoRes = await db.query<{ id: string }>(
    `insert into shift_handovers (organization_id, summary, created_by, is_sample)
     values ($1, 'Sample handover', $2, true) returning id`,
    [orgId, mgr1Id],
  );
  const notifsBefore = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from notifications where user_id = $1 and kind = 'report_submitted'`,
    [mgrApproverId],
  );
  const sampleRepRes = await db.query<{ id: string }>(
    `insert into accomplishment_reports (organization_id, report_date, submitted_by, assigned_head_id, status, is_sample)
     values ($1, '2026-11-24', $2, $3, 'submitted', true) returning id`,
    [orgId, mgr1Id, mgrApproverId],
  );
  const notifsAfter = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from notifications where user_id = $1 and kind = 'report_submitted'`,
    [mgrApproverId],
  );
  assert.equal(notifsAfter.rows[0]?.cnt, notifsBefore.rows[0]?.cnt);

  // Also insert a sample daily_activity WITH photos; purge_expired_sample_records() must spare it until storage photos are cleared
  const samplePhotoPath = `${orgId}/${mgr1Id}/sample-photo.jpg`;
  const samplePhotoActRes = await db.query<{ id: string }>(
    `insert into daily_activities (organization_id, logged_by, activity_type, photo_storage_paths, photo_urls, is_sample)
     values ($1, $2, 'pump_monitoring', array[$3]::text[], array[$4]::text[], true)
     returning id`,
    [orgId, mgr1Id, samplePhotoPath, `https://example.supabase.co/storage/v1/object/public/activity-media/${samplePhotoPath}`],
  );
  const samplePhotoActId = samplePhotoActRes.rows[0].id;

  // Backdate sample_expires_at via session trigger bypass isn't allowed; drop trigger check not needed — delete via alter trigger disable/enable?
  // Or test expired visibility + purge cleanly by temporarily disabling trg_*_sample_lifecycle for test setup!
  await db.exec(`
    alter table daily_activities disable trigger trg_daily_activities_sample_lifecycle;
    alter table job_orders disable trigger trg_job_orders_sample_lifecycle;
    alter table shift_handovers disable trigger trg_shift_handovers_sample_lifecycle;
    alter table accomplishment_reports disable trigger trg_accomplishment_reports_sample_lifecycle;
    update daily_activities set sample_expires_at = now() - interval '1 minute' where id in ('${sampleActId}', '${samplePhotoActId}');
    update job_orders set sample_expires_at = now() - interval '1 minute' where id = '${sampleJoRes.rows[0].id}';
    update shift_handovers set sample_expires_at = now() - interval '1 minute' where id = '${sampleHoRes.rows[0].id}';
    update accomplishment_reports set sample_expires_at = now() - interval '1 minute' where id = '${sampleRepRes.rows[0].id}';
    alter table daily_activities enable trigger trg_daily_activities_sample_lifecycle;
    alter table job_orders enable trigger trg_job_orders_sample_lifecycle;
    alter table shift_handovers enable trigger trg_shift_handovers_sample_lifecycle;
    alter table accomplishment_reports enable trigger trg_accomplishment_reports_sample_lifecycle;
  `);

  // Expired sample disappears from reads for BOTH creator and admin
  await setAuthUid(db, mgr1Id);
  await db.exec('begin; set local role authenticated;');
  const expiredCreatorSee = await db.query<{ cnt: number }>(`select count(*)::int as cnt from daily_activities where id = $1`, [sampleActId]);
  await db.exec('commit;');
  assert.equal(expiredCreatorSee.rows[0]?.cnt, 0);

  await setAuthUid(db, adminId);
  await db.exec('begin; set local role authenticated;');
  const expiredAdminSee = await db.query<{ cnt: number }>(`select count(*)::int as cnt from daily_activities where id = $1`, [sampleActId]);
  await db.exec('commit;');
  assert.equal(expiredAdminSee.rows[0]?.cnt, 0);

  // purge_expired_sample_records() is service_role-only, deletes photo-less expired samples, spares photo-bearing expired samples, and never touches real JO
  const purgePriv = await db.query<{ auth: boolean }>(
    `select has_function_privilege('authenticated', 'purge_expired_sample_records()', 'EXECUTE') as auth`,
  );
  assert.equal(purgePriv.rows[0]?.auth, false);

  await setAuthUid(db, null);
  await db.exec('begin; set local role service_role;');
  const purged = await db.query<{ activities_deleted: number; job_orders_deleted: number; handovers_deleted: number; reports_deleted: number }>(
    `select * from purge_expired_sample_records()`,
  );
  await db.exec('commit;');
  assert.deepEqual(purged.rows[0], {
    activities_deleted: 1,
    job_orders_deleted: 1,
    handovers_deleted: 1,
    reports_deleted: 1,
  });

  // Photo-bearing expired sample remains so /api/activities/purge-photos can remove Storage objects cleanly first
  const photoSampleStillHere = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from daily_activities where id = $1`,
    [samplePhotoActId],
  );
  assert.equal(photoSampleStillHere.rows[0]?.cnt, 1);

  // Once /api/activities/purge-photos removes Storage objects and clears photo columns, SQL purge deletes the row
  await db.query(
    `update daily_activities set photo_urls = '{}', photo_storage_paths = '{}', photos_purged_at = now() where id = $1`,
    [samplePhotoActId],
  );
  await db.exec('begin; set local role service_role;');
  const purgedAfterPhotoClear = await db.query<{ activities_deleted: number }>(
    `select activities_deleted from purge_expired_sample_records()`,
  );
  await db.exec('commit;');
  assert.equal(purgedAfterPhotoClear.rows[0]?.activities_deleted, 1);
  const photoSampleGone = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt from daily_activities where id = $1`,
    [samplePhotoActId],
  );
  assert.equal(photoSampleGone.rows[0]?.cnt, 0);

  const realJoStillHere = await db.query<{ cnt: number }>(`select count(*)::int as cnt from job_orders where id = $1`, [realJoRes.rows[0].id]);
  assert.equal(realJoStillHere.rows[0]?.cnt, 1);

  // Re-running 034 migration is idempotent
  await db.exec(sql34);

  // 18. 035 Department heads: sample-only edits, review exceptions, sample photo queue, storage policy, health
  // Re-apply 035 because the 034 re-run above restored its older purge_expired_sample_records(); also proves idempotency.
  const sql35 = fs.readFileSync(path.join(MIGRATIONS_DIR, '035_dept_head_sample_only_edits.sql'), 'utf8');
  await db.exec(sql35);

  const NOT_ALLOWED = /Department heads|read-only|row-level security/i;

  // Admin creates one REAL row in each of the four tables.
  const realIds = await runAs(adminId, async () => {
    const act = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, activity_type) values ($1, 'pump_monitoring') returning id`,
      [orgId],
    );
    const jo = await db.query<{ id: string }>(
      `insert into job_orders (organization_id, jo_number, title, created_by) values ($1, 'AUTO', 'Real JO 035', $2) returning id`,
      [orgId, adminId],
    );
    const ho = await db.query<{ id: string }>(
      `insert into shift_handovers (organization_id, summary, created_by) values ($1, 'Real handover 035', $2) returning id`,
      [orgId, adminId],
    );
    const rep = await db.query<{ id: string }>(
      `insert into accomplishment_reports (organization_id, report_date, submitted_by, assigned_head_id, status)
       values ($1, '2026-11-25', $2, $3, 'submitted') returning id`,
      [orgId, adminId, mgr1Id],
    );
    return { act: act.rows[0].id, jo: jo.rows[0].id, ho: ho.rows[0].id, rep: rep.rows[0].id };
  }, true);

  // A department head cannot edit or delete any real row.
  const realEdits: Array<[string, string, unknown[]]> = [
    [`update daily_activities set notes = 'tamper' where id = $1`, 'activity edit', [realIds.act]],
    [`update job_orders set title = 'tamper' where id = $1`, 'job order edit', [realIds.jo]],
    [`update job_orders set status = 'completed' where id = $1`, 'job order status', [realIds.jo]],
    [`update shift_handovers set summary = 'tamper' where id = $1`, 'handover edit', [realIds.ho]],
    [`update accomplishment_reports set summary_notes = 'tamper' where id = $1`, 'report edit', [realIds.rep]],
    [`update accomplishment_reports set entries = '[{"x":1}]'::jsonb where id = $1`, 'report entries edit', [realIds.rep]],
    [`delete from daily_activities where id = $1`, 'activity delete', [realIds.act]],
    [`delete from job_orders where id = $1`, 'job order delete', [realIds.jo]],
    [`delete from shift_handovers where id = $1`, 'handover delete', [realIds.ho]],
    [`delete from accomplishment_reports where id = $1`, 'report delete', [realIds.rep]],
  ];
  for (const [sql, label, params] of realEdits) {
    if (sql.startsWith('delete')) {
      // RLS may hide the row (0 rows affected) or the 035 guard may raise; either way the row must survive.
      let affected = 0;
      try {
        affected = await runAs(mgr1Id, async () => (await db.query(sql, params)).affectedRows ?? 0);
      } catch (err) {
        assert.match(String(err instanceof Error ? err.message : err), NOT_ALLOWED, `manager must not do: ${label}`);
      }
      assert.equal(affected, 0, `manager must not do: ${label}`);
    } else {
      await assert.rejects(() => runAs(mgr1Id, () => db.query(sql, params)), NOT_ALLOWED, `manager must not do: ${label}`);
    }
  }
  for (const [table, id] of [
    ['daily_activities', realIds.act],
    ['job_orders', realIds.jo],
    ['shift_handovers', realIds.ho],
    ['accomplishment_reports', realIds.rep],
  ] as const) {
    await setAuthUid(db, null);
    const still = await db.query<{ cnt: number }>(`select count(*)::int as cnt from ${table} where id = $1`, [id]);
    assert.equal(still.rows[0].cnt, 1, `${table} real row must survive the department head delete attempts`);
  }

  // ...and cannot bypass the guard by flipping the sample flag or changing a verification payload alongside.
  await assert.rejects(
    () => runAs(mgr1Id, () => db.query(`update daily_activities set status = 'verified', notes = 'tamper' where id = $1`, [realIds.act])),
    NOT_ALLOWED,
  );
  await assert.rejects(
    () => runAs(mgr1Id, () => db.query(`update daily_activities set status = 'draft' where id = $1`, [realIds.act])),
    /only verify or flag/i,
  );
  await assert.rejects(
    () => runAs(mgr1Id, () => db.query(`update job_orders set is_sample = true where id = $1`, [realIds.jo])),
    /Sample flag|Department heads/i,
  );

  // Review actions stay available to department heads.
  await runAs(mgr1Id, async () => {
    const v = await db.query(
      `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), review_note = 'ok' where id = $1`,
      [realIds.act, mgr1Id],
    );
    assert.equal(v.affectedRows, 1);
    const c = await db.query(
      `update accomplishment_reports set status = 'checked', checked_by = $2, checked_at = now(), head_remarks = 'good' where id = $1`,
      [realIds.rep, mgr1Id],
    );
    assert.equal(c.affectedRows, 1);
  });

  // Admins (and service_role / SQL) are unaffected on real rows.
  await runAs(adminId, async () => {
    const u = await db.query(`update job_orders set title = 'Admin fixed' where id = $1`, [realIds.jo]);
    assert.equal(u.affectedRows, 1);
  });
  await setAuthUid(db, null);
  await db.query(`update shift_handovers set summary = 'service edit' where id = $1`, [realIds.ho]);

  // Department head sandbox: full create / edit / delete on SAMPLE rows in all four tables.
  await runAs(mgr1Id, async () => {
    const act = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, is_sample) values ($1, $2, 'pump_monitoring', true) returning id`,
      [orgId, mgr1Id],
    );
    const jo = await db.query<{ id: string }>(
      `insert into job_orders (organization_id, jo_number, title, created_by, is_sample) values ($1, 'AUTO', 'S', $2, true) returning id`,
      [orgId, mgr1Id],
    );
    const ho = await db.query<{ id: string }>(
      `insert into shift_handovers (organization_id, summary, created_by, is_sample) values ($1, 'S', $2, true) returning id`,
      [orgId, mgr1Id],
    );
    const rep = await db.query<{ id: string }>(
      `insert into accomplishment_reports (organization_id, report_date, submitted_by, status, is_sample) values ($1, '2026-11-25', $2, 'draft', true) returning id`,
      [orgId, mgr1Id],
    );
    assert.equal((await db.query(`update daily_activities set notes = 'edited' where id = $1`, [act.rows[0].id])).affectedRows, 1);
    assert.equal((await db.query(`update job_orders set title = 'edited' where id = $1`, [jo.rows[0].id])).affectedRows, 1);
    assert.equal((await db.query(`update shift_handovers set summary = 'edited' where id = $1`, [ho.rows[0].id])).affectedRows, 1);
    assert.equal((await db.query(`update accomplishment_reports set summary_notes = 'edited' where id = $1`, [rep.rows[0].id])).affectedRows, 1);
    assert.equal((await db.query(`delete from daily_activities where id = $1`, [act.rows[0].id])).affectedRows, 1);
    assert.equal((await db.query(`delete from job_orders where id = $1`, [jo.rows[0].id])).affectedRows, 1);
    assert.equal((await db.query(`delete from shift_handovers where id = $1`, [ho.rows[0].id])).affectedRows, 1);
    assert.equal((await db.query(`delete from accomplishment_reports where id = $1`, [rep.rows[0].id])).affectedRows, 1);
  });

  // 24h cleanup is self-sufficient: expired samples with photos are deleted in SQL and their files are queued.
  const photoA = `${orgId}/2026-11-25/sample-aaa.webp`;
  const photoB = `${orgId}/2026-11-25/sample-bbb.webp`;
  const foreignPhoto = '99999999-9999-4999-8999-999999999999/2026-11-25/sample-ccc.webp';
  const photoSampleId = await runAs(mgr1Id, async () => {
    const r = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, is_sample, photo_storage_paths, photo_urls)
       values ($1, $2, 'pump_monitoring', true, $3::text[], $4::text[]) returning id`,
      [orgId, mgr1Id, [photoA, foreignPhoto], [`/api/activities/photo?path=${encodeURIComponent(photoB)}`]],
    );
    return r.rows[0].id;
  }, true);
  await setAuthUid(db, null);
  await db.exec(`
    alter table daily_activities disable trigger trg_daily_activities_sample_lifecycle;
    update daily_activities set sample_expires_at = now() - interval '1 minute' where id = '${photoSampleId}';
    alter table daily_activities enable trigger trg_daily_activities_sample_lifecycle;
  `);

  const healthBefore = await runAs(adminId, async () => {
    const h = await db.query<{ h: Record<string, unknown> }>(`select sample_cleanup_health() as h`);
    return h.rows[0].h;
  });
  assert.equal(healthBefore.overdue_samples, 0, 'a sample expired a minute ago is not yet "overdue"');
  assert.equal(healthBefore.pg_cron_scheduled, false);
  await assert.rejects(
    () => runAs(mgr1Id, () => db.query(`select sample_cleanup_health()`)),
    /Only admins/i,
  );

  await setAuthUid(db, null);
  await db.exec('begin; set local role service_role;');
  const purge35 = await db.query<{ activities_deleted: number }>(`select * from purge_expired_sample_records()`);
  await db.exec('commit;');
  assert.equal(purge35.rows[0].activities_deleted, 1, 'expired sample with photos is deleted in SQL, not left behind');
  const rowGone = await db.query<{ cnt: number }>(`select count(*)::int as cnt from daily_activities where id = $1`, [photoSampleId]);
  assert.equal(rowGone.rows[0].cnt, 0);

  const queued = await db.query<{ storage_path: string }>(`select storage_path from sample_photo_cleanup order by storage_path`);
  assert.deepEqual(queued.rows.map((r) => r.storage_path), [photoA, photoB], 'own-org photo paths queued; foreign-org path ignored');

  await db.exec('begin; set local role service_role;');
  await db.query(`select * from purge_expired_sample_records()`);
  await db.exec('commit;');
  const queuedAgain = await db.query<{ cnt: number }>(`select count(*)::int as cnt from sample_photo_cleanup`);
  assert.equal(queuedAgain.rows[0].cnt, 2, 're-running the purge never duplicates queue rows');

  await assert.rejects(
    () => runAs(adminId, () => db.query(`select * from sample_photo_cleanup`)),
    /permission denied/i,
  );

  // Storage: department heads may handle sample-* objects only; operators/admins keep full access.
  await db.exec(`grant usage on schema storage to authenticated; grant select, insert, delete on storage.objects to authenticated; grant select on public.user_profiles to authenticated;`);
  const realObj = `${orgId}/2026-11-25/123-real.webp`;
  const sampleObj = `${orgId}/2026-11-25/sample-123.webp`;
  await assert.rejects(
    () => runAs(mgr1Id, () => db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [realObj])),
    /row-level security/i,
  );
  await runAs(mgr1Id, async () => {
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [sampleObj]);
  }, true);
  await runAs(adminId, async () => {
    await db.query(`insert into storage.objects (bucket_id, name) values ('activity-media', $1)`, [realObj]);
  }, true);
  await runAs(mgr1Id, async () => {
    const delReal = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [realObj]);
    assert.equal(delReal.affectedRows, 0, 'department head cannot delete a real activity photo');
    const delSample = await db.query(`delete from storage.objects where bucket_id = 'activity-media' and name = $1`, [sampleObj]);
    assert.equal(delSample.affectedRows, 1, 'department head can delete a sample photo');
  });

  // 035 idempotent
  await db.exec(sql35);

  // 19. 036 Realtime publication for edit_grants (registered, idempotent, and safe if publication is missing)
  const rtEditGrants = await db.query<{ schemaname: string; tablename: string }>(
    `select schemaname, tablename
     from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'edit_grants'`,
  );
  assert.equal(rtEditGrants.rows.length, 1);
  assert.deepEqual(rtEditGrants.rows[0], { schemaname: 'public', tablename: 'edit_grants' });

  // Re-running 036 migration is idempotent
  const sql36 = fs.readFileSync(path.join(MIGRATIONS_DIR, '036_realtime_edit_grants.sql'), 'utf8');
  await db.exec(sql36);
  const rtEditGrantsAfter = await db.query<{ cnt: number }>(
    `select count(*)::int as cnt
     from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'edit_grants'`,
  );
  assert.equal(rtEditGrantsAfter.rows[0]?.cnt, 1);

  // Guard handles environments without supabase_realtime publication cleanly
  await db.exec('begin; drop publication supabase_realtime;');
  await db.exec(sql36);
  await db.exec('rollback;');

}
