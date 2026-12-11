import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase', 'migrations');

async function initSupabaseShim(db: PGlite) {
  await db.exec(`
    create schema if not exists auth;
    create schema if not exists storage;

    do $$ begin
      create role authenticated;
    exception when duplicate_object then null;
    end $$;

    do $$ begin
      create role anon;
    exception when duplicate_object then null;
    end $$;

    do $$ begin
      create role service_role;
    exception when duplicate_object then null;
    end $$;

    create table if not exists auth.users (
      id uuid primary key default gen_random_uuid(),
      email text,
      raw_user_meta_data jsonb default '{}'::jsonb,
      raw_app_meta_data jsonb default '{}'::jsonb,
      created_at timestamptz not null default now()
    );

    create or replace function auth.uid() returns uuid
    language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;

    create or replace function auth.role() returns text
    language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '')
    $$;

    create table if not exists storage.buckets (
      id text primary key,
      name text not null,
      public boolean default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );

    create table if not exists storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text,
      name text,
      owner uuid default auth.uid()
    );
    alter table storage.objects enable row level security;

    do $$ begin
      create publication supabase_realtime;
    exception when duplicate_object then null;
    end $$;
  `);
}

async function setAuthUid(db: PGlite, uid: string | null) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
}

// Reviewer-edit guards on a submitted incident report (076 content freeze, 077 routing freeze). Kept as a
// module-level helper: the main migration test is one huge function sitting at tsc's recursion limit, so each
// extra statement inside it overflows the type checker.
async function assertReviewerEditsRejected(
  db: PGlite,
  runAs: <T>(uid: string | null, fn: () => Promise<T>, commit?: boolean) => Promise<T>,
  reviewerId: string,
  reportId: string,
  otherUserId: string,
) {
  const cases: Array<[string, unknown[], RegExp]> = [
    [`update incident_reports set status = 'noted', incident_details = 'Altered by reviewer' where id = $1`, [reportId], /cannot be altered during review/i],
    [`update incident_reports set status = 'noted', involved_operator_ids = array[$2::uuid] where id = $1`, [reportId, otherUserId], /Routing of a submitted incident report/i],
    [`update incident_reports set status = 'noted', assigned_superior_id = $2 where id = $1`, [reportId, otherUserId], /Routing of a submitted incident report/i],
  ];
  for (const [sql, params, expected] of cases) {
    await setAuthUid(db, reviewerId);
    await db.exec('begin; set local role authenticated;');
    try {
      await assert.rejects(db.query(sql, params), expected);
    } finally {
      await db.exec('rollback;');
    }
  }
}

describe('PGlite SQL migrations (all) execution & security invariants', () => {
  it('executes every migration cleanly and enforces sign-up, sample-log, department-head, change-request, storage, org-seed, station-code, PM credit, PM locations, route store, and audit invariants', async () => {
    const db = new PGlite({ extensions: { pgcrypto } });
    await initSupabaseShim(db);

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    assert.ok(files.length >= 30, `Expected >= 30 migrations, found ${files.length}`);

    for (const f of files) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
      try {
        await db.exec(sql);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        assert.fail(`Migration ${f} failed in PGlite: ${msg}`);
      }
    }

    // 1. 032/019 Sign-up bootstrap lockdown: empty DB blocks sign-ups; bootstrap creates org; sign-up starts as inactive viewer; explicit helper promotes admin
    const adminId = '11111111-1111-4111-8111-111111111111';
    const mgr1Id = '22222222-2222-4222-8222-222222222222';
    const mgrApproverId = '33333333-3333-4333-8333-333333333333';

    const bootPrivs = await db.query<{ pub: boolean; anon: boolean; auth: boolean }>(
      `select
         has_function_privilege('public', 'bootstrap_initial_org_admin(text, text, text)', 'EXECUTE') as pub,
         has_function_privilege('anon', 'bootstrap_initial_org_admin(text, text, text)', 'EXECUTE') as anon,
         has_function_privilege('authenticated', 'bootstrap_initial_org_admin(text, text, text)', 'EXECUTE') as auth`,
    );
    assert.equal(bootPrivs.rows[0]?.pub, false);
    assert.equal(bootPrivs.rows[0]?.anon, false);
    assert.equal(bootPrivs.rows[0]?.auth, false);

    await assert.rejects(
      () =>
        db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'stranger@bpwi.test', $2::jsonb)`, [
          adminId,
          JSON.stringify({ full_name: 'Stranger' }),
        ]),
      /Organization is not initialized/i,
    );

    await db.query(`select bootstrap_initial_org_admin('BP Waterworks, Inc.')`);

    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'admin@bpwi.test', $2::jsonb)`, [
      adminId,
      JSON.stringify({ full_name: 'Admin User' }),
    ]);

    const p1Before = await db.query<{ role: string; is_active: boolean }>(
      `select role::text, is_active from user_profiles where id = $1`,
      [adminId],
    );
    assert.equal(p1Before.rows[0]?.role, 'viewer');
    assert.equal(p1Before.rows[0]?.is_active, false);

    await db.query(`select bootstrap_initial_org_admin('BP Waterworks, Inc.', 'admin@bpwi.test', 'Admin User')`);

    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'manager1@bpwi.test', $2::jsonb)`, [
      mgr1Id,
      JSON.stringify({ full_name: 'Pending Manager' }),
    ]);

    const p1 = await db.query<{ role: string; is_active: boolean; organization_id: string }>(
      `select role::text, is_active, organization_id from user_profiles where id = $1`,
      [adminId],
    );
    assert.equal(p1.rows[0]?.role, 'admin');
    assert.equal(p1.rows[0]?.is_active, true);
    const orgId = p1.rows[0].organization_id;

    const p2 = await db.query<{ role: string; is_active: boolean }>(
      `select role::text, is_active from user_profiles where id = $1`,
      [mgr1Id],
    );
    assert.equal(p2.rows[0]?.role, 'viewer');
    assert.equal(p2.rows[0]?.is_active, false);

    const signupNotifs = await db.query<{ kind: string }>(
      `select kind from notifications where user_id = $1 and kind = 'user_pending'`,
      [adminId],
    );
    assert.equal(signupNotifs.rows.length, 1);

    // Promote second user & add a delegated manager approver
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'head2@bpwi.test', $2::jsonb)`, [
      mgrApproverId,
      JSON.stringify({ full_name: 'Other Head' }),
    ]);
    await db.query(`update user_profiles set role = 'manager', is_active = true, can_approve = true where id in ($1, $2)`, [
      mgr1Id,
      mgrApproverId,
    ]);

    // Seed operators, shifts, areas across org 1 and a foreign org 2
    const op1Res = await db.query<{ id: string }>(
      `insert into operators (organization_id, full_name) values ($1, 'Op One') returning id`,
      [orgId],
    );
    const opId = op1Res.rows[0].id;

    const shift1Res = await db.query<{ id: string }>(
      `insert into shift_types (organization_id, code, duration_hours) values ($1, '7-4', 8) returning id`,
      [orgId],
    );
    const shift2Res = await db.query<{ id: string }>(
      `insert into shift_types (organization_id, code, duration_hours) values ($1, '10-7', 8) returning id`,
      [orgId],
    );
    const shift1Id = shift1Res.rows[0].id;
    const shift2Id = shift2Res.rows[0].id;

    const org2Res = await db.query<{ id: string }>(`insert into organizations (name) values ('Other Org') returning id`);
    const org2Id = org2Res.rows[0].id;
    const foreignOpRes = await db.query<{ id: string }>(
      `insert into operators (organization_id, full_name) values ($1, 'Foreign Op') returning id`,
      [org2Id],
    );
    const foreignOpId = foreignOpRes.rows[0].id;

    // 2. 020 Cross-org validation on change_request_items (plus 021 direct-insert guard)
    await setAuthUid(db, mgr1Id);
    await assert.rejects(
      () =>
        db.query(
          `insert into change_requests (organization_id, requester_id, title, status) values ($1, $2, 'Sneaky Preapproved', 'approved')`,
          [orgId, mgr1Id],
        ),
      /must start in draft or pending/i,
    );

    const reqCrossRes = await db.query<{ id: string }>(
      `insert into change_requests (organization_id, requester_id, title) values ($1, $2, 'Test Req') returning id`,
      [orgId, mgr1Id],
    );
    const reqId = reqCrossRes.rows[0].id;

    await assert.rejects(
      () =>
        db.query(
          `insert into change_request_items (request_id, organization_id, target_table, action, operator_id, schedule_date, shift_type_id)
           values ($1, $2, 'schedule_assignments', 'upsert', $3, '2026-11-20', $4)`,
          [reqId, orgId, foreignOpId, shift1Id],
        ),
      /does not belong to this organization/i,
    );

    // Insert 2 valid schedule items into reqId
    const item1Res = await db.query<{ id: string }>(
      `insert into change_request_items (request_id, organization_id, target_table, action, operator_id, schedule_date, shift_type_id, original_state)
       values ($1, $2, 'schedule_assignments', 'upsert', $3, '2026-11-20', $4, null) returning id`,
      [reqId, orgId, opId, shift1Id],
    );
    const item2Res = await db.query<{ id: string }>(
      `insert into change_request_items (request_id, organization_id, target_table, action, operator_id, schedule_date, shift_type_id, original_state)
       values ($1, $2, 'schedule_assignments', 'upsert', $3, '2026-11-21', $4, null) returning id`,
      [reqId, orgId, opId, shift2Id],
    );
    const item1Id = item1Res.rows[0].id;
    const item2Id = item2Res.rows[0].id;

    await db.query(`select submit_change_request($1, 'Please review')`, [reqId]);

    // 3. 020 Pending -> Draft rollback + 021 direct table approval/title-tamper bypasses blocked for delegated approvers & admins
    await assert.rejects(
      () => db.query(`update change_requests set status = 'draft' where id = $1`, [reqId]),
      /cannot be moved back to draft/i,
    );
    await assert.rejects(
      () => db.query(`update change_requests set status = 'approved' where id = $1`, [reqId]),
      /only be changed through approve_change_request/i,
    );
    await assert.rejects(
      () => db.query(`update change_requests set title = 'Tampered Pending Title' where id = $1`, [reqId]),
      /Pending requests cannot be edited by the requester/i,
    );

    // Non-requester approver and admin also cannot directly flip status without RPC
    await setAuthUid(db, mgrApproverId);
    await assert.rejects(
      () => db.query(`update change_requests set status = 'approved' where id = $1`, [reqId]),
      /only be changed through approve_change_request/i,
    );
    await setAuthUid(db, adminId);
    await assert.rejects(
      () => db.query(`update change_requests set status = 'rejected' where id = $1`, [reqId]),
      /only be changed through approve_change_request/i,
    );
    await setAuthUid(db, mgr1Id);

    // 4. 020 No self-approval by delegated manager or by admin without p_allow_self_override
    await assert.rejects(
      () => db.query(`select approve_change_request($1, array[$2]::uuid[])`, [reqId, item1Id]),
      /cannot approve their own change requests/i,
    );

    // Create admin's own request to verify admin override flag
    await setAuthUid(db, adminId);
    const adminReqRes = await db.query<{ id: string }>(
      `insert into change_requests (organization_id, requester_id, title, status) values ($1, $2, 'Admin Req', 'draft') returning id`,
      [orgId, adminId],
    );
    const adminReqId = adminReqRes.rows[0].id;
    const adminItemRes = await db.query<{ id: string }>(
      `insert into change_request_items (request_id, organization_id, target_table, action, operator_id, schedule_date, shift_type_id)
       values ($1, $2, 'schedule_assignments', 'upsert', $3, '2026-11-22', $4) returning id`,
      [adminReqId, orgId, opId, shift1Id],
    );
    await db.query(`select submit_change_request($1, null)`, [adminReqId]);
    await assert.rejects(
      () => db.query(`select approve_change_request($1, array[$2]::uuid[])`, [adminReqId, adminItemRes.rows[0].id]),
      /explicit admin override required/i,
    );
    await db.query(
      `select approve_change_request($1, array[$2]::uuid[], null, 'Self override', false, true)`,
      [adminReqId, adminItemRes.rows[0].id],
    );
    const adminReqAfter = await db.query<{ status: string }>(`select status from change_requests where id = $1`, [adminReqId]);
    assert.equal(adminReqAfter.rows[0]?.status, 'approved');

    // 5. 020 Partial approval keeps header partially_approved, notifies requester, allows follow-up to approved
    await setAuthUid(db, mgrApproverId);
    const partialRes = await db.query<{ res: { status: string; remaining_pending_count: number; approved_count: number } }>(
      `select approve_change_request($1, array[$2]::uuid[], null, 'Batch 1', false, false) as res`,
      [reqId, item1Id],
    );
    assert.equal(partialRes.rows[0].res.status, 'partially_approved');
    assert.equal(partialRes.rows[0].res.remaining_pending_count, 1);
    assert.equal(partialRes.rows[0].res.approved_count, 1);

    const partialNotif = await db.query<{ kind: string; title: string }>(
      `select kind, title from notifications where user_id = $1 and kind = 'request_partially_approved'`,
      [mgr1Id],
    );
    assert.equal(partialNotif.rows.length, 1);
    assert.equal(partialNotif.rows[0].title, 'Change Request Partially Approved');

    const fullRes = await db.query<{ res: { status: string; remaining_pending_count: number } }>(
      `select approve_change_request($1, array[$2]::uuid[], null, 'Batch 2', false, false) as res`,
      [reqId, item2Id],
    );
    assert.equal(fullRes.rows[0].res.status, 'approved');
    assert.equal(fullRes.rows[0].res.remaining_pending_count, 0);

    // 6. 020 reject_change_request blocked on already-approved request
    await assert.rejects(
      () => db.query(`select reject_change_request($1, 'Too late')`, [reqId]),
      /Cannot reject change request in approved status/i,
    );

    // 7. 020 Standby conflict + Leave update (no duplicate) + Leave overlap conflict
    await db.query(
      `insert into standby_assignments (organization_id, operator_id, schedule_date, standby_type) values ($1, $2, '2026-11-25', 'OC')`,
      [orgId, opId],
    );
    const leaveRowRes = await db.query<{ id: string }>(
      `insert into leave_records (organization_id, operator_id, leave_code, start_date, end_date) values ($1, $2, 'VL', '2026-12-01', '2026-12-02') returning id`,
      [orgId, opId],
    );
    const leaveId = leaveRowRes.rows[0].id;

    await setAuthUid(db, mgr1Id);
    const conflictReqRes = await db.query<{ id: string }>(
      `insert into change_requests (organization_id, requester_id, title) values ($1, $2, 'Conflict & Leave') returning id`,
      [orgId, mgr1Id],
    );
    const cReqId = conflictReqRes.rows[0].id;

    // Standby item saw 'OC' originally, we'll mutate live standby to 'DWP' before approval
    const sbItemRes = await db.query<{ id: string }>(
      `insert into change_request_items (request_id, organization_id, target_table, action, operator_id, schedule_date, standby_type, original_state)
       values ($1, $2, 'standby_assignments', 'upsert', $3, '2026-11-25', 'ERP', '{"standby_type":"OC"}'::jsonb) returning id`,
      [cReqId, orgId, opId],
    );
    // Valid leave edit targeting existing leaveId (updating end_date 2026-12-02 -> 2026-12-03)
    const leaveEditItemRes = await db.query<{ id: string }>(
      `insert into change_request_items (request_id, organization_id, target_table, target_id, action, operator_id, schedule_date, leave_code, leave_start_date, leave_end_date, original_state)
       values ($1, $2, 'leave_records', $3, 'upsert', $4, '2026-12-01', 'VL', '2026-12-01', '2026-12-03', '{"leave_code":"VL","start_date":"2026-12-01","end_date":"2026-12-02"}'::jsonb) returning id`,
      [cReqId, orgId, leaveId, opId],
    );
    // Overlapping new leave insert (target_id = null, dates 2026-12-02..2026-12-04)
    const leaveOverlapItemRes = await db.query<{ id: string }>(
      `insert into change_request_items (request_id, organization_id, target_table, target_id, action, operator_id, schedule_date, leave_code, leave_start_date, leave_end_date, original_state)
       values ($1, $2, 'leave_records', null, 'upsert', $3, '2026-12-02', 'SL', '2026-12-02', '2026-12-04', null) returning id`,
      [cReqId, orgId, opId],
    );

    await db.query(`select submit_change_request($1, null)`, [cReqId]);

    // Concurrent edit to standby_assignments before approval
    await db.query(
      `update standby_assignments set standby_type = 'DWP' where organization_id = $1 and operator_id = $2 and schedule_date = '2026-11-25'`,
      [orgId, opId],
    );

    await setAuthUid(db, mgrApproverId);
    const conflictApproveRes = await db.query<{ res: { approved_count: number; conflict_count: number } }>(
      `select approve_change_request($1, array[$2, $3, $4]::uuid[], null, null, false, false) as res`,
      [cReqId, sbItemRes.rows[0].id, leaveEditItemRes.rows[0].id, leaveOverlapItemRes.rows[0].id],
    );

    assert.equal(conflictApproveRes.rows[0].res.approved_count, 1); // Only leaveEditItem succeeded
    assert.equal(conflictApproveRes.rows[0].res.conflict_count, 2); // sbItem + leaveOverlapItem conflicted

    const sbLive = await db.query<{ standby_type: string }>(
      `select standby_type from standby_assignments where operator_id = $1 and schedule_date = '2026-11-25'`,
      [opId],
    );
    assert.equal(sbLive.rows[0]?.standby_type, 'DWP'); // Live standby preserved, not blindly overwritten

    const leavesLive = await db.query<{ id: string; end_date: string }>(
      `select id, end_date::text from leave_records where operator_id = $1`,
      [opId],
    );
    assert.equal(leavesLive.rows.length, 1); // Updated in place, no duplicate!
    assert.equal(leavesLive.rows[0].id, leaveId);
    assert.equal(leavesLive.rows[0].end_date, '2026-12-03');

    // 8. 021 RLS policies lock out direct approver updates on change_requests and change_request_items
    const crPolicies = await db.query<{ tablename: string; policyname: string; qual: string | null; with_check: string | null }>(
      `select tablename::text, policyname::text, qual, with_check
       from pg_policies
       where schemaname = 'public'
         and tablename in ('change_requests', 'change_request_items')
         and policyname in ('change_requests update', 'change_request_items update')`,
    );
    assert.equal(crPolicies.rows.length, 2);
    for (const pol of crPolicies.rows) {
      assert.ok(!(pol.qual ?? '').includes('is_approver'), `${pol.policyname} qual should not allow is_approver`);
      assert.ok(!(pol.with_check ?? '').includes('is_approver'), `${pol.policyname} with_check should not allow is_approver`);
    }

    // 9. 021 activity-media storage bucket is private with org-scoped read policy
    const bucketRes = await db.query<{ public: boolean }>(
      `select public from storage.buckets where id = 'activity-media'`,
    );
    assert.equal(bucketRes.rows[0]?.public, false);

    const storagePols = await db.query<{ policyname: string }>(
      `select policyname::text from pg_policies where schemaname = 'storage' and tablename = 'objects'`,
    );
    const storagePolNames = storagePols.rows.map((r) => r.policyname);
    assert.ok(!storagePolNames.includes('activity-media public read'));
    assert.ok(storagePolNames.includes('activity-media org read'));

    // 10. 021 seed_bpwi_iloilo_org_chart is admin-only, revoked from public/anon, and name-free
    const privRes = await db.query<{ pub: boolean; anon: boolean; auth: boolean }>(
      `select
         has_function_privilege('public', 'seed_bpwi_iloilo_org_chart(uuid)', 'EXECUTE') as pub,
         has_function_privilege('anon', 'seed_bpwi_iloilo_org_chart(uuid)', 'EXECUTE') as anon,
         has_function_privilege('authenticated', 'seed_bpwi_iloilo_org_chart(uuid)', 'EXECUTE') as auth`,
    );
    assert.equal(privRes.rows[0]?.pub, false);
    assert.equal(privRes.rows[0]?.anon, false);
    assert.equal(privRes.rows[0]?.auth, true);

    await setAuthUid(db, mgr1Id);
    await assert.rejects(
      () => db.query(`select seed_bpwi_iloilo_org_chart($1)`, [orgId]),
      /only organization admins/i,
    );

    await setAuthUid(db, adminId);
    await assert.rejects(
      () => db.query(`select seed_bpwi_iloilo_org_chart($1)`, [org2Id]),
      /only organization admins/i,
    );

    await db.query(`delete from org_positions where organization_id = $1`, [orgId]);
    await db.query(`select seed_bpwi_iloilo_org_chart($1)`, [orgId]);
    const seededRes = await db.query<{ total: number; named: number; vacant: number }>(
      `select
         count(*)::int as total,
         count(*) filter (where fallback_name is not null)::int as named,
         count(*) filter (where is_vacant = true)::int as vacant
       from org_positions
       where organization_id = $1`,
      [orgId],
    );
    assert.ok(seededRes.rows[0].total >= 20);
    assert.equal(seededRes.rows[0].named, 0);
    assert.equal(seededRes.rows[0].vacant, seededRes.rows[0].total);

    // 11. 022 Consolidate 6 station codes (PW, RM, LD, MR, WM, WD) -> 3 (PL, FD, WD) idempotently & admin-only
    await setAuthUid(db, mgr1Id);
    await assert.rejects(
      () => db.query(`select consolidate_station_codes_for_org($1)`, [orgId]),
      /only organization admins/i,
    );

    await setAuthUid(db, adminId);
    await assert.rejects(
      () => db.query(`select consolidate_station_codes_for_org($1)`, [org2Id]),
      /only organization admins/i,
    );

    const pwRes = await db.query<{ id: string }>(
      `insert into area_codes (organization_id, code, name, category) values ($1, 'PW', 'Plant Works', 'station') returning id`,
      [orgId],
    );
    const rmRes = await db.query<{ id: string }>(
      `insert into area_codes (organization_id, code, name, category, sub_sites) values ($1, 'RM', 'Repair & Maintenance', 'station', array['Pump A', 'Valve 1']) returning id`,
      [orgId],
    );
    const ldRes = await db.query<{ id: string }>(
      `insert into area_codes (organization_id, code, name, category, sub_sites) values ($1, 'LD', 'Leak Detection', 'station', array['Zone 1', 'Valve 1']) returning id`,
      [orgId],
    );
    const mrRes = await db.query<{ id: string }>(
      `insert into area_codes (organization_id, code, name, category) values ($1, 'MR', 'Meter Reading', 'station') returning id`,
      [orgId],
    );
    const wmRes = await db.query<{ id: string }>(
      `insert into area_codes (organization_id, code, name, category) values ($1, 'WM', 'Well Monitoring', 'station') returning id`,
      [orgId],
    );
    await db.query(
      `insert into area_codes (organization_id, code, name, category) values
       ($1, 'WD', 'Water Delivery', 'station'),
       ($1, 'RD', 'Rest Day', 'rest'),
       ($1, 'AL', 'Annual Leave', 'leave')`,
      [orgId],
    );

    const pwId = pwRes.rows[0].id;
    const rmId = rmRes.rows[0].id;
    const ldId = ldRes.rows[0].id;
    const mrId = mrRes.rows[0].id;
    const wmId = wmRes.rows[0].id;

    await db.query(
      `insert into operators (organization_id, full_name, default_station) values
       ($1, 'Legacy PW Op', 'PW'),
       ($1, 'Legacy RM Op', 'RM'),
       ($1, 'Legacy LD Op', 'LD')`,
      [orgId],
    );

    await db.query(
      `insert into schedule_assignments (organization_id, operator_id, schedule_date, shift_type_id, area_code_id) values
       ($1, $2, '2026-12-10', $3, $4),
       ($1, $2, '2026-12-11', $3, $5)`,
      [orgId, opId, shift1Id, pwId, rmId],
    );
    const actRes = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, lead_operator_id, area_code_id, activity_type) values ($1, $2, $3, 'leak_detection') returning id`,
      [orgId, opId, ldId],
    );
    const joRes = await db.query<{ id: string }>(
      `insert into job_orders (organization_id, jo_number, title, area_code_id) values ($1, 'JO-TEST-001', 'Meter Check', $2) returning id`,
      [orgId, mrId],
    );
    const hoRes = await db.query<{ id: string }>(
      `insert into shift_handovers (organization_id, area_code_id, summary) values ($1, $2, 'Well check complete') returning id`,
      [orgId, wmId],
    );
    const crRes = await db.query<{ id: string }>(
      `insert into change_requests (organization_id, requester_id, title, status) values ($1, $2, 'Legacy Area Req', 'draft') returning id`,
      [orgId, adminId],
    );
    const criRes = await db.query<{ id: string }>(
      `insert into change_request_items (request_id, organization_id, target_table, action, operator_id, schedule_date, shift_type_id, area_code_id, original_state)
       values ($1, $2, 'schedule_assignments', 'upsert', $3, '2026-12-12', $4, $5, $6::jsonb) returning id`,
      [crRes.rows[0].id, orgId, opId, shift1Id, rmId, JSON.stringify({ shift_type_id: shift1Id, area_code_id: pwId })],
    );

    // Run consolidation twice to assert idempotency
    await db.query(`select consolidate_station_codes_for_org($1)`, [orgId]);
    await db.query(`select consolidate_station_codes_for_org($1)`, [orgId]);

    // 022 safety net: retired codes are archived and every rewritten row records old -> new area id
    const archived = await db.query<{ code: string }>(
      `select original->>'code' as code from area_code_archive where organization_id = $1 and original ? 'code' order by 1`,
      [orgId],
    );
    assert.deepEqual(archived.rows.map((r) => r.code), ['LD', 'MR', 'PW', 'RM', 'WM'].filter((c) => archived.rows.some((r) => r.code === c)));
    assert.ok(archived.rows.some((r) => r.code === 'PW') && archived.rows.some((r) => r.code === 'RM'));
    const remapped = await db.query<{ n: number }>(
      `select count(*)::int as n from area_code_remap where organization_id = $1 and source_table = 'schedule_assignments'`,
      [orgId],
    );
    assert.ok(remapped.rows[0].n >= 1);
    // second (idempotent) run must not duplicate the archive
    const archivedAgain = await db.query<{ n: number }>(`select count(*)::int as n from area_code_archive where organization_id = $1 and original ? 'code'`, [orgId]);
    assert.equal(archivedAgain.rows[0].n, archived.rows.length);

    const postAreas = await db.query<{ id: string; code: string; name: string; category: string; sub_sites: string[] }>(
      `select id, code, name, category, sub_sites from area_codes where organization_id = $1 order by category, code`,
      [orgId],
    );
    const stationAreas = postAreas.rows.filter((a) => a.category === 'station');
    assert.deepEqual(
      stationAreas.map((a) => a.code),
      ['FD', 'PL', 'WD'],
    );
    assert.deepEqual(
      postAreas.rows.filter((a) => a.category !== 'station').map((a) => a.code),
      ['AL', 'RD'],
    );

    const plArea = stationAreas.find((a) => a.code === 'PL')!;
    const fdArea = stationAreas.find((a) => a.code === 'FD')!;
    assert.equal(plArea.name, 'Plant Operations');
    assert.equal(fdArea.name, 'Field Operations');
    assert.deepEqual(fdArea.sub_sites, ['Pump A', 'Valve 1', 'Zone 1']);

    const postAsgs = await db.query<{ schedule_date: string; area_code_id: string }>(
      `select schedule_date::text, area_code_id from schedule_assignments where operator_id = $1 and schedule_date in ('2026-12-10', '2026-12-11') order by schedule_date`,
      [opId],
    );
    assert.equal(postAsgs.rows[0]?.area_code_id, plArea.id);
    assert.equal(postAsgs.rows[1]?.area_code_id, fdArea.id);

    const postAct = await db.query<{ area_code_id: string }>(`select area_code_id from daily_activities where id = $1`, [actRes.rows[0].id]);
    const postJo = await db.query<{ area_code_id: string }>(`select area_code_id from job_orders where id = $1`, [joRes.rows[0].id]);
    const postHo = await db.query<{ area_code_id: string }>(`select area_code_id from shift_handovers where id = $1`, [hoRes.rows[0].id]);
    const postCri = await db.query<{ area_code_id: string; orig_area: string }>(
      `select area_code_id, original_state->>'area_code_id' as orig_area from change_request_items where id = $1`,
      [criRes.rows[0].id],
    );
    assert.equal(postAct.rows[0]?.area_code_id, fdArea.id);
    assert.equal(postJo.rows[0]?.area_code_id, fdArea.id);
    assert.equal(postHo.rows[0]?.area_code_id, fdArea.id);
    assert.equal(postCri.rows[0]?.area_code_id, fdArea.id);
    assert.equal(postCri.rows[0]?.orig_area, plArea.id);

    const postOps = await db.query<{ full_name: string; default_station: string }>(
      `select full_name, default_station from operators where organization_id = $1 and full_name like 'Legacy %' order by full_name`,
      [orgId],
    );
    assert.deepEqual(postOps.rows, [
      { full_name: 'Legacy LD Op', default_station: 'FD' },
      { full_name: 'Legacy PW Op', default_station: 'PL' },
      { full_name: 'Legacy RM Op', default_station: 'FD' },
    ]);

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

    const runAs = async <T,>(uid: string | null, fn: () => Promise<T>, commit = false): Promise<T> => {
      await setAuthUid(db, uid);
      await db.exec('begin; set local role authenticated;');
      try {
        const out = await fn();
        await db.exec(commit ? 'commit;' : 'rollback;');
        return out;
      } catch (err) {
        await db.exec('rollback;');
        throw err;
      }
    };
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
       values ($1, '2026-11-25', $2, $2, 'submitted') returning id`,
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

    const DENIED_ERR = /row-level security|not allowed|Department heads|Schedulers|Only admins|Operators/i;
    const assertBlockedSql = async (uid: string, sql: string, params: unknown[], label: string) => {
      let affected = 0;
      try {
        affected = await runAs(uid, async () => (await db.query(sql, params)).affectedRows ?? 0);
      } catch (err) {
        assert.match(String(err instanceof Error ? err.message : err), DENIED_ERR, `${label} rejected with unexpected error`);
        return;
      }
      assert.equal(affected, 0, `${label} should affect 0 rows when not throwing`);
    };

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
      const res = await db.query(`update job_orders set status = 'completed' where id = $1`, [jo26Id]);
      assert.equal(res.affectedRows, 1, 'assigned operator can complete real JO');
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

    // 27. Migration 045: PAC & Polymer (Cationic) seeding + Pavia Plant chemical_dosing inventory sync
    const sql45 = fs.readFileSync(path.join(MIGRATIONS_DIR, '045_pac_polymer_consumables.sql'), 'utf8');
    await db.exec(sql45);

    const chemSeedRes = await db.query<{ code: string; name: string; unit: string; low_stock_threshold: string }>(
      `select code, name, unit, low_stock_threshold::text
       from consumable_items
       where organization_id = $1 and code in ('PAC', 'POLYMER_CATIONIC')
       order by sort_order`,
      [orgId],
    );
    assert.deepEqual(
      chemSeedRes.rows.map((r) => [r.code, r.name, r.unit, Number(r.low_stock_threshold)]),
      [
        ['PAC', 'Poly Aluminum Chloride (PAC)', 'kg', 50],
        ['POLYMER_CATIONIC', 'Polymer (Cationic)', 'kg', 25],
      ],
    );

    // Reject chemical_dosing at any non-Pavia site
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'chemical_dosing', '2026-12-03', 'Wakeboard Plant', '{"pacAmount":2,"pacUnit":"sacks","pacKg":50}'::jsonb, false)`,
            [orgId, subUserId],
          ),
        ),
      /applicable only at Pavia Plant/i,
    );

    // Reject chemical_dosing when both PAC and Polymer are empty / non-positive
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'chemical_dosing', '2026-12-03', 'Pavia Plant', '{}'::jsonb, false)`,
            [orgId, subUserId],
          ),
        ),
      /requires at least one positive quantity/i,
    );

    // Sample chemical_dosing at Pavia Plant (logged by dept head mgr1Id) does NOT deduct real stock
    const sampleChemRes = await runAs(mgr1Id, () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'chemical_dosing', '2026-12-03', 'Pavia Plant', '{"pacAmount":2,"pacUnit":"sacks","pacKg":50}'::jsonb, true)
         returning id`,
        [orgId, mgr1Id],
      ),
    );
    const sampleChemMovs = await runAs(mgr1Id, () =>
      db.query(
        `select id from consumable_movements where activity_id = $1`,
        [sampleChemRes.rows[0].id],
      ),
    );
    assert.equal(sampleChemMovs.rows.length, 0);

    // Real chemical_dosing log at Pavia Plant deducts both PAC (2 sacks = 50 kg) and Polymer (10 kg)
    const chemMovs = await runAs(subUserId, async () => {
      const realChemRes = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'chemical_dosing', '2026-12-03', 'Pavia Plant', '{"pacAmount":2,"pacUnit":"sacks","polymerAmount":10,"polymerUnit":"kg"}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      const realChemId = realChemRes.rows[0].id;
      const movs = await db.query<{ code: string; site_name: string; quantity_delta: string; movement_type: string }>(
        `select ci.code, cm.site_name, cm.quantity_delta::text, cm.movement_type
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
         where cm.activity_id = $1
         order by ci.code`,
        [realChemId],
      );
      await db.query(`delete from daily_activities where id = $1`, [realChemId]);
      const postDel = await db.query(`select id from consumable_movements where activity_id = $1`, [realChemId]);
      assert.equal(postDel.rows.length, 0);
      return movs;
    });
    assert.deepEqual(
      chemMovs.rows.map((r) => [r.code, r.site_name, Number(r.quantity_delta), r.movement_type]),
      [
        ['PAC', 'Pavia Plant', -50, 'activity_usage'],
        ['POLYMER_CATIONIC', 'Pavia Plant', -10, 'activity_usage'],
      ],
    );

    // Re-running 045 migration is idempotent
    await db.exec(sql45);

    // 27b. Migration 046: Bag Filter SKUs, New-only stock deduction (washed = 0), Pavia daily meters & Head/Admin-only cost rates
    const sql46 = fs.readFileSync(path.join(MIGRATIONS_DIR, '046_pavia_plant_ops_and_bag_filters.sql'), 'utf8');
    await db.exec(sql46);

    const bfSeedRes = await db.query<{ code: string; unit: string; unit_cost: string }>(
      `select code, unit, unit_cost::text
       from consumable_items
       where organization_id = $1 and code like 'BAG_FILTER_%'
       order by sort_order`,
      [orgId],
    );
    assert.deepEqual(
      bfSeedRes.rows.map((r) => [r.code, r.unit, Number(r.unit_cost)]),
      [
        ['BAG_FILTER_5UM', 'pcs', 0],
        ['BAG_FILTER_50UM', 'pcs', 0],
        ['BAG_FILTER_100UM', 'pcs', 0],
        ['BAG_FILTER_150UM', 'pcs', 0],
        ['BAG_FILTER_5UM_WASHED', 'pcs', 0],
        ['BAG_FILTER_50UM_WASHED', 'pcs', 0],
        ['BAG_FILTER_100UM_WASHED', 'pcs', 0],
        ['BAG_FILTER_150UM_WASHED', 'pcs', 0],
      ],
    );

    // Bag filter at Pavia Plant: 3 new + 4 washed deducts ONLY -3 pcs from BAG_FILTER_5UM
    const bfMovsPavia = await runAs(subUserId, async () => {
      const bfAct = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'bag_filter_replacement', '2026-12-03', 'Pavia Plant', '{"micronRating":"5","newCount":3,"washedCount":4,"housings":["BF1","BF2"]}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      const actId = bfAct.rows[0].id;
      const movs = await db.query<{ code: string; site_name: string; quantity_delta: string }>(
        `select ci.code, cm.site_name, cm.quantity_delta::text
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
         where cm.activity_id = $1`,
        [actId],
      );
      await db.query(`delete from daily_activities where id = $1`, [actId]);
      return movs.rows.map((r) => [r.code, r.site_name, Number(r.quantity_delta)]);
    });
    assert.deepEqual(bfMovsPavia, [['BAG_FILTER_5UM', 'Pavia Plant', -3]]);

    // Washed-only replacement at Pavia Plant succeeds with 0 stock movements (no double charge!)
    const bfWashedMovs = await runAs(subUserId, async () => {
      const bfAct = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'bag_filter_replacement', '2026-12-03', 'Pavia Plant', '{"micronRating":"5","newCount":0,"washedCount":5}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      const actId = bfAct.rows[0].id;
      const movs = await db.query(`select id from consumable_movements where activity_id = $1`, [actId]);
      await db.query(`delete from daily_activities where id = $1`, [actId]);
      return movs.rows;
    });
    assert.equal(bfWashedMovs.length, 0);

    // Well replacement using 100 um deducts -2 pcs from BAG_FILTER_100UM
    const bfWellMovs = await runAs(subUserId, async () => {
      const bfAct = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'bag_filter_replacement', '2026-12-03', 'Well 4 BAR', '{"micronRating":"100","newCount":2,"washedCount":0}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      const actId = bfAct.rows[0].id;
      const movs = await db.query<{ code: string; site_name: string; quantity_delta: string }>(
        `select ci.code, cm.site_name, cm.quantity_delta::text
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
         where cm.activity_id = $1`,
        [actId],
      );
      await db.query(`delete from daily_activities where id = $1`, [actId]);
      return movs.rows.map((r) => [r.code, r.site_name, Number(r.quantity_delta)]);
    });
    assert.deepEqual(bfWellMovs, [['BAG_FILTER_100UM', 'Well 4 BAR', -2]]);

    // pavia_plant_cost_rates: Heads (note mgr1Id was temporarily set to scheduler at step 15 -> restore to manager first or check with admin/manager!)
    await setAuthUid(db, null);
    await db.query(`update user_profiles set role = 'manager', can_approve = false where id = $1`, [mgr1Id]);

    await runAs(
      mgr1Id,
      async () => {
        const insRate = await db.query<{ id: string }>(
          `insert into pavia_plant_cost_rates (organization_id, effective_date, power_rate_per_kwh, power_meter_multiplier, pac_cost_per_kg)
           values ($1, '2026-12-01', 12.5, 20, 45) returning id`,
          [orgId],
        );
        assert.ok(insRate.rows[0].id);
      },
      true,
    );

    // Operator cannot see or insert cost rates
    await runAs(subUserId, async () => {
      const opReadRates = await db.query(`select id from pavia_plant_cost_rates`);
      assert.equal(opReadRates.rows.length, 0);
    });
    await assertBlockedSql(
      subUserId,
      `insert into pavia_plant_cost_rates (organization_id, effective_date, power_rate_per_kwh) values ($1, '2026-12-02', 9.5)`,
      [orgId],
      'operator insert pavia_plant_cost_rates',
    );

    // pavia_plant_daily_readings: operator inserts & updates unverified, cannot self-verify, locked after manager verifies
    let paviaReadId = '';
    await runAs(
      subUserId,
      async () => {
        const insRead = await db.query<{ id: string }>(
          `insert into pavia_plant_daily_readings (organization_id, reading_date, power_meter_kwh, intake_raw_m3, pre_mmf_m3, distribution_m3, free_water_m3, logged_by)
           values ($1, '2026-12-02', 1000, 5000, 4800, 4300, 200, $2) returning id`,
          [orgId, subUserId],
        );
        paviaReadId = insRead.rows[0].id;
        const updOwn = await db.query(
          `update pavia_plant_daily_readings set free_water_m3 = 210 where id = $1`,
          [paviaReadId],
        );
        assert.equal(updOwn.affectedRows, 1);
      },
      true,
    );

    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `update pavia_plant_daily_readings set verified_by = $2, verified_at = now() where id = $1`,
            [paviaReadId, subUserId],
          ),
        ),
      /verify|row-level security policy/i,
    );

    await runAs(
      mgr1Id,
      async () => {
        const ver = await db.query(
          `update pavia_plant_daily_readings set verified_by = $2, verified_at = now() where id = $1`,
          [paviaReadId, mgr1Id],
        );
        assert.equal(ver.affectedRows, 1);
      },
      true,
    );

    await assertBlockedSql(
      subUserId,
      `update pavia_plant_daily_readings set notes = 'after verify tamper' where id = $1`,
      [paviaReadId],
      'operator edit verified pavia_plant_daily_readings',
    );

    await runAs(
      adminId,
      async () => {
        await db.query(`delete from pavia_plant_daily_readings where id = $1`, [paviaReadId]);
        await db.query(`delete from pavia_plant_cost_rates where organization_id = $1`, [orgId]);
      },
      true,
    );

    // Re-running 046 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql46);

    // 27c. Migration 047: Decoupled pavia_plant_config, diesel_cost_per_l, meter proof photos & equipment snapshot
    const sql47 = fs.readFileSync(path.join(MIGRATIONS_DIR, '047_pavia_plant_overhaul.sql'), 'utf8');
    await db.exec(sql47);

    // Org-seeded config is readable by operator, writable ONLY by Head/Admin
    await runAs(subUserId, async () => {
      const cfgRead = await db.query<{ power_meter_multiplier: string }>(
        `select power_meter_multiplier::text from pavia_plant_config where organization_id = $1`,
        [orgId],
      );
      assert.equal(cfgRead.rows.length, 1);
      assert.equal(Number(cfgRead.rows[0].power_meter_multiplier), 1);
    });
    await assertBlockedSql(
      subUserId,
      `update pavia_plant_config set power_meter_multiplier = 20 where organization_id = $1`,
      [orgId],
      'operator update pavia_plant_config',
    );
    await runAs(
      mgr1Id,
      async () => {
        const updCfg = await db.query<{ power_meter_multiplier: string }>(
          `update pavia_plant_config set power_meter_multiplier = 20 where organization_id = $1 returning power_meter_multiplier::text`,
          [orgId],
        );
        assert.equal(Number(updCfg.rows[0].power_meter_multiplier), 20);
      },
      true,
    );

    // Operator still sees 20x multiplier in pavia_plant_config while pavia_plant_cost_rates remains invisible
    await runAs(subUserId, async () => {
      const opCfg = await db.query<{ power_meter_multiplier: string }>(
        `select power_meter_multiplier::text from pavia_plant_config where organization_id = $1`,
        [orgId],
      );
      assert.equal(Number(opCfg.rows[0].power_meter_multiplier), 20);
    });

    // diesel_cost_per_l on pavia_plant_cost_rates & meter_photo_storage_paths in activity_media_is_referenced()
    await runAs(
      mgr1Id,
      async () => {
        const insRate47 = await db.query<{ diesel_cost_per_l: string }>(
          `insert into pavia_plant_cost_rates (organization_id, effective_date, power_rate_per_kwh, diesel_cost_per_l)
           values ($1, '2026-12-03', 11.5, 62.5) returning diesel_cost_per_l::text`,
          [orgId],
        );
        assert.equal(Number(insRate47.rows[0].diesel_cost_per_l), 62.5);
      },
      true,
    );

    const meterPhotoPath = `${orgId}/2026-12-03/pavia-meter-q1-1.webp`;
    let meterReadId = '';
    await runAs(
      subUserId,
      async () => {
        const insMeter = await db.query<{ id: string }>(
          `insert into pavia_plant_daily_readings (
             organization_id, reading_date, power_meter_kwh, intake_raw_m3, pre_mmf_m3, distribution_m3, free_water_m3,
             meter_photo_urls, meter_photo_storage_paths, product_tank_levels, active_pumps, clarifier_desludging, logged_by
           )
           values (
             $1, '2026-12-03', 1050, 5200, 5000, 4400, 220,
             ARRAY['/api/activities/photo?path=' || $3], ARRAY[$3],
             '{"tank1Pct":80}'::jsonb, '{"preMmfBooster":"main","distBooster":"spare"}'::jsonb, '{"clarifier1Runs":2}'::jsonb, $2
           )
           returning id`,
          [orgId, subUserId, meterPhotoPath],
        );
        meterReadId = insMeter.rows[0].id;
        const refCheck = await db.query<{ referenced: boolean }>(
          `select activity_media_is_referenced($1) as referenced`,
          [meterPhotoPath],
        );
        assert.equal(refCheck.rows[0].referenced, true);
      },
      true,
    );

    await runAs(
      adminId,
      async () => {
        await db.query(`delete from pavia_plant_daily_readings where id = $1`, [meterReadId]);
        await db.query(`delete from pavia_plant_cost_rates where organization_id = $1`, [orgId]);
      },
      true,
    );

    // Re-running 047 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql47);

    // 27d. Migration 048: Chemical & Consumable Stock Transfers (field activity + transfer_group_id)
    const sql48 = fs.readFileSync(path.join(MIGRATIONS_DIR, '048_consumable_stock_transfers.sql'), 'utf8');
    await db.exec(sql48);

    // Same source and destination site is rejected (errcode 22023)
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'stock_transfer', '2026-12-03', 'Pavia Plant', '{"destinationSite":"  pavia plant ","items":[{"itemCode":"CHLORINE_GRAN","quantity":1,"packUnit":"drum_45kg","baseQty":45,"baseUnit":"kg"}]}'::jsonb, false)`,
            [orgId, subUserId],
          ),
        ),
      /must be different/i,
    );

    // Sample stock_transfer creates 0 inventory movements
    await runAs(mgr1Id, async () => {
      const sRes = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'stock_transfer', '2026-12-03', 'Pavia Plant', '{"destinationSite":"Wakeboard Plant","items":[{"itemCode":"CHLORINE_GRAN","quantity":2,"packUnit":"drum_45kg","baseQty":90,"baseUnit":"kg"}]}'::jsonb, true)
         returning id`,
        [orgId, mgr1Id],
      );
      const sMovs = await db.query(`select id from consumable_movements where activity_id = $1`, [sRes.rows[0].id]);
      assert.equal(sMovs.rows.length, 0);
      await db.query(`delete from daily_activities where id = $1`, [sRes.rows[0].id]);
    }, true);

    // Operator logs 2 x 45 kg drums of Chlorine Granules + 4 pcs 5um Bag Filter from Pavia Plant -> Wakeboard Plant
    const xferMovs = await runAs(subUserId, async () => {
      const ins = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values (
           $1, $2, 'stock_transfer', '2026-12-03', 'Pavia Plant',
           '{"destinationSite":"Wakeboard Plant","referenceNo":"XFER-048","vehicleOrPlate":"ABC-1234","items":[{"itemCode":"CHLORINE_GRAN","quantity":2,"packUnit":"drum_45kg","baseQty":90,"baseUnit":"kg"},{"itemCode":"BAG_FILTER_5UM","quantity":4,"packUnit":"pcs","baseQty":4,"baseUnit":"pcs"}]}'::jsonb,
           false
         )
         returning id`,
        [orgId, subUserId],
      );
      const actId = ins.rows[0].id;
      const movs = await db.query<{
        code: string;
        site_name: string;
        movement_type: string;
        quantity_delta: string;
        transfer_group_id: string | null;
        reference_no: string | null;
      }>(
        `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text, cm.transfer_group_id::text, cm.reference_no
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
         where cm.activity_id = $1
         order by ci.code, cm.movement_type`,
        [actId],
      );
      assert.equal(movs.rows.length, 4);
      const grpIds = new Set(movs.rows.map((r) => r.transfer_group_id));
      assert.equal(grpIds.size, 1);
      assert.ok(movs.rows[0].transfer_group_id);

      // Delete activity cascades cleanly to remove all paired transfer movements
      await db.query(`delete from daily_activities where id = $1`, [actId]);
      const postDel = await db.query(`select id from consumable_movements where activity_id = $1`, [actId]);
      assert.equal(postDel.rows.length, 0);
      return movs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta), r.reference_no]);
    });
    assert.deepEqual(xferMovs, [
      ['BAG_FILTER_5UM', 'Wakeboard Plant', 'transfer_in', 4, 'XFER-048'],
      ['BAG_FILTER_5UM', 'Pavia Plant', 'transfer_out', -4, 'XFER-048'],
      ['CHLORINE_GRAN', 'Wakeboard Plant', 'transfer_in', 90, 'XFER-048'],
      ['CHLORINE_GRAN', 'Pavia Plant', 'transfer_out', -90, 'XFER-048'],
    ]);

    // Re-running 048 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql48);

    // 27e. Migration 049: Operator RESTRICT, Transfer Validation + Pack Table, 14-day Backdate & Flagged Revisions
    const sql49 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '049_data_integrity_and_transfer_hardening.sql'),
      'utf8',
    );
    await db.exec(sql49);

    // Deleting an operator with schedule_assignments history MUST fail with ON DELETE RESTRICT (23503)
    await assert.rejects(
      () => runAs(adminId, () => db.query(`delete from operators where id = $1`, [opId]), true),
      /foreign key|restrict|violates/i,
    );
    // An unused operator can still be deleted cleanly
    await runAs(
      adminId,
      async () => {
        const tmpOp = await db.query<{ id: string }>(
          `insert into operators (organization_id, full_name) values ($1, 'Temp Unused Op') returning id`,
          [orgId],
        );
        const delUnused = await db.query(`delete from operators where id = $1`, [tmpOp.rows[0].id]);
        assert.equal(delUnused.affectedRows, 1);
      },
      true,
    );

    // Seed pm_locations & opening PAC stock at Pavia Plant for transfer validation tests
    let openMovId = '';
    await runAs(
      adminId,
      async () => {
        await db.query(
          `insert into pm_locations (organization_id, name, sort_order) values
           ($1, 'Pavia Plant', 1),
           ($1, 'Wakeboard Plant', 2)
           on conflict do nothing`,
          [orgId],
        );
        const pacRow = await db.query<{ id: string }>(
          `select id from consumable_items where organization_id = $1 and code = 'PAC' limit 1`,
          [orgId],
        );
        const insOpen = await db.query<{ id: string }>(
          `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, created_by)
           values ($1, $2, 'Pavia Plant', 'opening_stock', 50, ((now() at time zone 'Asia/Manila')::date)::text::date, $3)
           returning id`,
          [orgId, pacRow.rows[0].id, adminId],
        );
        openMovId = insOpen.rows[0].id;
      },
      true,
    );

    const manilaDateRes = await db.query<{ today: string; old_date: string }>(
      `select
         to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD') as today,
         to_char(((now() at time zone 'Asia/Manila')::date - 20), 'YYYY-MM-DD') as old_date`,
    );
    const manilaTodaySql = manilaDateRes.rows[0].today;
    const oldBackdateSql = manilaDateRes.rows[0].old_date;

    // Unknown typo site ("Pavai Plnat") rejected
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'stock_transfer', $3, 'Pavia Plant', '{"destinationSite":"Pavai Plnat","items":[{"itemCode":"PAC","quantity":1,"packUnit":"sack_25kg","baseQty":25}]}'::jsonb, false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /Unknown transfer destination site/i,
    );

    // Overdraft transfer (99,999 kg with only 50 kg available) rejected
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'stock_transfer', $3, 'Pavia Plant', '{"destinationSite":"Wakeboard Plant","items":[{"itemCode":"PAC","quantity":99999,"packUnit":"kg","baseQty":99999}]}'::jsonb, false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /Insufficient stock/i,
    );

    // Client spoofed baseQty=5000 with quantity=1 & packUnit='sack_25kg' computes exact server 25 kg
    const serverComputedMovs = await runAs(subUserId, async () => {
      const ins = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'stock_transfer', $3, '  pavia plant ', '{"destinationSite":"wakeboard   plant","items":[{"itemCode":"PAC","quantity":1,"packUnit":"sack_25kg","baseQty":5000}]}'::jsonb, false)
         returning id`,
        [orgId, subUserId, manilaTodaySql],
      );
      const actId = ins.rows[0].id;
      const movs = await db.query<{ site_name: string; movement_type: string; quantity_delta: string }>(
        `select site_name, movement_type, quantity_delta::text
         from consumable_movements
         where activity_id = $1
         order by movement_type`,
        [actId],
      );
      await db.query(`delete from daily_activities where id = $1`, [actId]);
      return movs.rows.map((r) => [r.site_name, r.movement_type, Number(r.quantity_delta)]);
    });
    assert.deepEqual(serverComputedMovs, [
      ['Wakeboard Plant', 'transfer_in', 25],
      ['Pavia Plant', 'transfer_out', -25],
    ]);

    // 14-day backdate limit: operator cannot insert activity_date 20 days ago
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'chemical_dosing', $3, 'Pavia Plant', '{"pacAmount":1,"pacUnit":"sacks"}'::jsonb, false)`,
            [orgId, subUserId, oldBackdateSql],
          ),
        ),
      /within the last 14 days/i,
    );

    // Flagged log resubmission captures immutable revision snapshot in daily_activity_revisions
    let revActId = '';
    await runAs(
      subUserId,
      async () => {
        const ins = await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, notes, details, status, is_sample)
           values ($1, $2, 'chemical_dosing', $3, 'Pavia Plant', 'First entry', '{"pacAmount":1,"pacUnit":"sacks"}'::jsonb, 'submitted', false)
           returning id`,
          [orgId, subUserId, manilaTodaySql],
        );
        revActId = ins.rows[0].id;
      },
      true,
    );

    await runAs(
      mgr1Id,
      async () => {
        await db.query(
          `update daily_activities
           set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Recount PAC sacks'
           where id = $1`,
          [revActId, mgr1Id],
        );
      },
      true,
    );

    await runAs(
      subUserId,
      async () => {
        const upd = await db.query<{ revision_count: number; resubmitted_at: string | null }>(
          `update daily_activities
           set status = 'submitted', notes = 'Corrected entry', details = '{"pacAmount":2,"pacUnit":"sacks"}'::jsonb
           where id = $1
           returning revision_count, resubmitted_at::text`,
          [revActId],
        );
        assert.equal(upd.rows[0].revision_count, 1);
        assert.ok(upd.rows[0].resubmitted_at);

        const revs = await db.query<{
          revision_no: number;
          previous_status: string;
          previous_review_note: string | null;
          previous_notes: string | null;
          previous_details: { pacAmount?: number };
        }>(
          `select revision_no, previous_status, previous_review_note, previous_notes, previous_details
           from daily_activity_revisions
           where activity_id = $1`,
          [revActId],
        );
        assert.equal(revs.rows.length, 1);
        assert.equal(revs.rows[0].revision_no, 1);
        assert.equal(revs.rows[0].previous_status, 'flagged');
        assert.equal(revs.rows[0].previous_review_note, 'Recount PAC sacks');
        assert.equal(revs.rows[0].previous_notes, 'First entry');
        assert.equal(revs.rows[0].previous_details.pacAmount, 1);
      },
      true,
    );

    await runAs(
      adminId,
      async () => {
        await db.query(`delete from daily_activities where id = $1`, [revActId]);
        if (openMovId) await db.query(`delete from consumable_movements where id = $1`, [openMovId]);
        await db.query(
          `delete from pm_locations where organization_id = $1 and name in ('Pavia Plant', 'Wakeboard Plant')`,
          [orgId],
        );
      },
      true,
    );

    // Re-running 049 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql49);

    // 27f. Migration 050: BPWI Service Areas & Site Topology + Wakeboard Sub-Assets + Chlorine DPD Reagent
    const sql50 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '050_service_areas_and_site_topology.sql'),
      'utf8',
    );
    await db.exec(sql50);

    await setAuthUid(db, null);
    await db.query(`select seed_bpwi_site_topology($1), seed_default_consumables($1)`, [orgId]);

    const topoCheck = await runAs(
      adminId,
      () =>
        db.query<{ name: string; area_code: string | null; site_type: string; inventory_site_name: string | null; is_active: boolean }>(
          `select name, area_code, site_type, inventory_site_name, is_active
           from pm_locations
           where organization_id = $1
             and name in (
               'Pavia Plant', 'Wakeboard Plant', 'Wakeboard Well 1', 'Wakeboard Well 2', 'Wakeboard Channel',
               'BAR Well 1', 'PRR Well 1', 'PR2 Well 5', 'DHP Tank 1', 'DHP Court', 'DHP Bulk Meter',
               'LEG Bulk Water Supply', 'LEG Tank 1', 'LEG Well 2'
             )
           order by name`,
          [orgId],
        ),
      true,
    );
    assert.equal(topoCheck.rows.length, 14);
    const legWell2 = topoCheck.rows.find((r) => r.name === 'LEG Well 2');
    assert.equal(legWell2?.is_active, false);
    const wbWell1 = topoCheck.rows.find((r) => r.name === 'Wakeboard Well 1');
    assert.equal(wbWell1?.inventory_site_name, 'Wakeboard Plant');

    const reagentPack = await db.query<{ factor: string }>(
      `select factor::text from consumable_pack_sizes where item_code = 'CHLORINE_REAGENT' and pack_unit = 'box_100'`,
    );
    assert.equal(Number(reagentPack.rows[0]?.factor), 100);

    // Chlorine refill logged against Wakeboard Well 1 deducts inventory from Wakeboard Plant
    const wbConsolidated = await runAs(subUserId, async () => {
      const ins = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'chlorine_refill', $3, 'Wakeboard Well 1', '{"chemicalType":"Calcium Hypochlorite 70% (granules)","amountAdded":10,"amountUnit":"kg"}'::jsonb, false)
         returning id`,
        [orgId, subUserId, manilaTodaySql],
      );
      const mov = await db.query<{ site_name: string; quantity_delta: string }>(
        `select site_name, quantity_delta::text from consumable_movements where activity_id = $1`,
        [ins.rows[0].id],
      );
      await db.query(`delete from daily_activities where id = $1`, [ins.rows[0].id]);
      return mov.rows[0];
    });
    assert.equal(wbConsolidated.site_name, 'Wakeboard Plant');
    assert.equal(Number(wbConsolidated.quantity_delta), -10);

    // Re-running 050 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql50);

    // 27g. Migration 051: Server-side activity-site validation & admin merge_pm_location RPC
    const sql51 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '051_activity_site_validation_and_location_merge.sql'),
      'utf8',
    );
    await db.exec(sql51);

    // Mismatched well_pull_out & flushing against Tank, plus inactive LEG Well 2, plus non-admin merge_pm_location must be rejected
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
             values ($1, $2, 'well_pull_out', $3, 'LEG Tank 1', false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /requires a Well site/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
             values ($1, $2, 'flushing', $3, 'LEG Tank 1', false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /Flushing requires a Phase, Village, Site, or Well/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
             values ($1, $2, 'pump_monitoring', $3, 'LEG Well 2', false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /inactive/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `select merge_pm_location($1::uuid, $2::uuid)`,
            ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'],
          ),
        ),
      /Only admins can merge/i,
    );

    await runAs(subUserId, async () => {
      // Valid combinations succeed
      const validIds = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
         values
           ($1, $2, 'well_pull_out', $3, 'Wakeboard Well 1', false),
           ($1, $2, 'flushing', $3, 'BAR Phase 1', false)
         returning id`,
        [orgId, subUserId, manilaTodaySql],
      );
      assert.equal(validIds.rows.length, 2);
      for (const r of validIds.rows) {
        await db.query(`delete from daily_activities where id = $1`, [r.id]);
      }
    });

    // Admin merges legacy 'Well 1 BAR' into canonical 'BAR Well 1' across all referencing tables
    await setAuthUid(db, null);
    const legPmSeed = await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status)
       values ($1, 'PULL', 'Legacy Pump Pull', array['Well 1 BAR', 'BAR Well 1'], $2, 'planned')
       returning id`,
      [orgId, manilaTodaySql],
    );
    const legPmId = legPmSeed.rows[0].id;

    const mergeResult = await runAs(
      adminId,
      async () => {
        const legacyLoc = await db.query<{ id: string }>(
          `insert into pm_locations (organization_id, name, sort_order, site_type)
           values ($1, 'Well 1 BAR', 99, 'well')
           on conflict (organization_id, lower(trim(name))) do update set name = excluded.name
           returning id`,
          [orgId],
        );
        const canonLoc = await db.query<{ id: string }>(
          `select id from pm_locations where organization_id = $1 and lower(trim(name)) = 'bar well 1' limit 1`,
          [orgId],
        );
        const legAct = await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
           values ($1, $2, 'well_pull_out', $3, 'Well 1 BAR', false)
           returning id`,
          [orgId, adminId, manilaTodaySql],
        );
        const pacItem = await db.query<{ id: string }>(
          `select id from consumable_items where organization_id = $1 and code = 'CHLORINE_GRAN' limit 1`,
          [orgId],
        );
        const legMov = await db.query<{ id: string }>(
          `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, created_by)
           values ($1, $2, 'Well 1 BAR', 'opening_stock', 25, $3, $4)
           returning id`,
          [orgId, pacItem.rows[0].id, manilaTodaySql, adminId],
        );

        const rpcRes = await db.query<{ merge_pm_location: { source_name: string; target_name: string; activities_updated: number; pm_tasks_updated: number; movements_updated: number } }>(
          `select merge_pm_location($1::uuid, $2::uuid)`,
          [legacyLoc.rows[0].id, canonLoc.rows[0].id],
        );

        const actAfter = await db.query<{ site_or_well: string }>(`select site_or_well from daily_activities where id = $1`, [legAct.rows[0].id]);
        const movAfter = await db.query<{ site_name: string }>(`select site_name from consumable_movements where id = $1`, [legMov.rows[0].id]);
        const srcStillExists = await db.query<{ id: string }>(`select id from pm_locations where id = $1`, [legacyLoc.rows[0].id]);

        // Cleanup activity/movement test records
        await db.query(`delete from daily_activities where id = $1`, [legAct.rows[0].id]);
        await db.query(`delete from consumable_movements where id = $1`, [legMov.rows[0].id]);

        return {
          rpc: rpcRes.rows[0].merge_pm_location,
          actSite: actAfter.rows[0]?.site_or_well,
          movSite: movAfter.rows[0]?.site_name,
          srcCount: srcStillExists.rows.length,
        };
      },
      true,
    );
    await setAuthUid(db, null);
    const pmAfter = await db.query<{ locations: string[] }>(`select locations from pm_tasks where id = $1`, [legPmId]);
    await db.query(`delete from pm_tasks where id = $1`, [legPmId]);

    assert.equal(mergeResult.rpc.source_name, 'Well 1 BAR');
    assert.equal(mergeResult.rpc.target_name, 'BAR Well 1');
    assert.equal(mergeResult.rpc.activities_updated, 1);
    assert.equal(mergeResult.rpc.pm_tasks_updated, 1);
    assert.equal(mergeResult.rpc.movements_updated, 1);
    assert.equal(mergeResult.actSite, 'BAR Well 1');
    assert.deepEqual(pmAfter.rows[0]?.locations, ['BAR Well 1']);
    assert.equal(mergeResult.movSite, 'BAR Well 1');
    assert.equal(mergeResult.srcCount, 0);

    // Re-running 051 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql51);

    // 27d. Migration 052: Schedulers and department heads can undo their own recent verification (<= 10m)
    const sql52 = fs.readFileSync(path.join(MIGRATIONS_DIR, '052_allow_self_verification_undo.sql'), 'utf8');
    await setAuthUid(db, null);
    await db.exec(sql52);

    const undoActIdRes = await runAs(
      subUserId,
      async () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, activity_date, logged_by, lead_operator_id, activity_type, status, is_sample)
           values ($1, $2, $3, $4, 'pump_monitoring', 'submitted', false)
           returning id`,
          [orgId, manilaTodaySql, subUserId, subOpId],
        ),
      true,
    );
    const undoActId = undoActIdRes.rows[0].id;

    // Scheduler verifies then immediately undoes back to submitted
    await runAs(
      schedUserId,
      async () => {
        const ver = await db.query(
          `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), review_note = null where id = $1`,
          [undoActId, schedUserId],
        );
        assert.equal(ver.affectedRows, 1, 'scheduler verifies log');
        const undo = await db.query(
          `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
          [undoActId],
        );
        assert.equal(undo.affectedRows, 1, 'scheduler can undo own recent verification');
      },
      true,
    );

    // Manager verifies then immediately undoes back to submitted
    await runAs(
      mgr1Id,
      async () => {
        const ver = await db.query(
          `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), review_note = null where id = $1`,
          [undoActId, mgr1Id],
        );
        assert.equal(ver.affectedRows, 1, 'manager verifies log');
        const undo = await db.query(
          `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
          [undoActId],
        );
        assert.equal(undo.affectedRows, 1, 'manager can undo own recent verification');
      },
      true,
    );

    // Verify again as manager, then assert another reviewer (scheduler) cannot undo it
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), review_note = null where id = $1`,
          [undoActId, mgr1Id],
        ),
      true,
    );
    await assert.rejects(
      () =>
        runAs(schedUserId, () =>
          db.query(
            `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
            [undoActId],
          ),
        ),
      /may only verify or flag/i,
      'scheduler must not undo a verification performed by another reviewer',
    );

    // Cannot undo to submitted while keeping verified_by / verified_at or demoting to draft
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(
            `update daily_activities set status = 'submitted' where id = $1`,
            [undoActId],
          ),
        ),
      /may only verify or flag/i,
      'manager must clear verified_by/verified_at when undoing verification',
    );
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(
            `update daily_activities set status = 'draft', verified_by = null, verified_at = null where id = $1`,
            [undoActId],
          ),
        ),
      /may only verify or flag/i,
      'reviewer must not demote verified log to draft',
    );

    // Backdate verification > 10m as superuser and assert own undo is rejected
    await setAuthUid(db, null);
    await db.query(
      `update daily_activities
       set verified_at = now() - interval '15 minutes',
           updated_at = now() - interval '15 minutes'
       where id = $1`,
      [undoActId],
    );
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(
            `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
            [undoActId],
          ),
        ),
      /may only verify or flag/i,
      'manager cannot undo verification after the 10-minute window',
    );

    await setAuthUid(db, null);
    await db.query(`delete from daily_activities where id = $1`, [undoActId]);
    // Re-running 052 migration is idempotent
    await db.exec(sql52);

    // 27e. Migration 053: Hierarchy (parent_id), pumphouses, multi-tank children, & parent stock rollup
    const sql53 = fs.readFileSync(path.join(MIGRATIONS_DIR, '053_site_hierarchy_and_topology_alignment.sql'), 'utf8');
    await setAuthUid(db, null);
    await db.exec(sql53);

    const locs53 = await db.query<{
      id: string;
      name: string;
      parent_id: string | null;
      area_code: string | null;
      site_type: string;
      tank_type: string;
      network_group: string | null;
      is_active: boolean;
    }>(
      `select id, name, parent_id, area_code, site_type, tank_type, network_group, is_active
       from pm_locations
       where organization_id = $1`,
      [orgId],
    );
    const byName53 = new Map(locs53.rows.map((r) => [r.name, r]));

    // Treatment plants have area_code = null (never 'PLANT')
    assert.equal(byName53.get('Pavia Plant')?.area_code, null);
    assert.equal(byName53.get('Wakeboard Plant')?.area_code, null);
    // Wakeboard sub-assets are children of Wakeboard Plant
    const wbPlantId = byName53.get('Wakeboard Plant')?.id;
    assert.ok(wbPlantId);
    assert.equal(byName53.get('Wakeboard Well 1')?.parent_id, wbPlantId);
    assert.equal(byName53.get('Wakeboard Well 2')?.parent_id, wbPlantId);
    assert.equal(byName53.get('Wakeboard Channel')?.parent_id, wbPlantId);

    // BAR Well 1 has Pumphouse + EWT children
    const barW1Id = byName53.get('BAR Well 1')?.id;
    assert.ok(barW1Id);
    assert.equal(byName53.get('BAR Well 1 Pumphouse')?.parent_id, barW1Id);
    assert.equal(byName53.get('BAR Well 1 Pumphouse')?.site_type, 'pumphouse');
    assert.equal(byName53.get('BAR Well 1 EWT')?.parent_id, barW1Id);

    // PRR Well 1 has Pumphouse + Ground Tank + Water Tank; Wells 2-4 + Pumphouse are inactive
    const prrW1Id = byName53.get('PRR Well 1')?.id;
    assert.ok(prrW1Id);
    assert.equal(byName53.get('PRR Well 1 Pumphouse')?.parent_id, prrW1Id);
    assert.equal(byName53.get('PRR Well 1 Ground Tank')?.parent_id, prrW1Id);
    assert.equal(byName53.get('PRR Well 1 Ground Tank')?.tank_type, 'ground');
    assert.equal(byName53.get('PRR Well 1 Water Tank')?.parent_id, prrW1Id);
    assert.equal(byName53.get('PRR Well 1 Water Tank')?.tank_type, 'water_tank');
    assert.equal(byName53.get('PRR Well 2')?.is_active, false);
    assert.equal(byName53.get('PRR Well 3')?.is_active, false);
    assert.equal(byName53.get('PRR Well 4')?.is_active, false);
    assert.equal(byName53.get('PRR Wells 2–4 Pumphouse')?.is_active, false);
    assert.equal(byName53.get('PRR Wells 2–4 Pumphouse')?.site_type, 'pumphouse');

    // PR2 Well 6 has Pumphouse + EWT + Water Tank
    const pr2W6Id = byName53.get('PR2 Well 6')?.id;
    assert.ok(pr2W6Id);
    assert.equal(byName53.get('PR2 Well 6 Pumphouse')?.parent_id, pr2W6Id);
    assert.equal(byName53.get('PR2 Well 6 EWT')?.parent_id, pr2W6Id);
    assert.equal(byName53.get('PR2 Well 6 Water Tank')?.parent_id, pr2W6Id);

    // DHP Entrance parents DHP Tank 1; DHP Bulk Meter active; DHP Court Pumphouse inactive
    const dhpEntId = byName53.get('DHP Entrance')?.id;
    assert.ok(dhpEntId);
    assert.equal(byName53.get('DHP Tank 1')?.parent_id, dhpEntId);
    assert.equal(byName53.get('DHP Bulk Meter')?.is_active, true);
    assert.equal(byName53.get('DHP Court Ground Tank')?.is_active, true);
    assert.equal(byName53.get('DHP Court Pumphouse')?.is_active, false);
    assert.equal(byName53.get('LEG Well 2')?.is_active, false);

    // Hierarchy cycle/self-parent guard + 'PLANT' normalization
    await assert.rejects(
      () => db.query(`update pm_locations set parent_id = id where id = $1`, [barW1Id]),
      /own parent facility/i,
    );
    await assert.rejects(
      () => db.query(`update pm_locations set parent_id = $2 where id = $1`, [barW1Id, byName53.get('BAR Well 1 Pumphouse')!.id]),
      /Circular site hierarchy/i,
    );

    // Chlorine refill logged against BAR Well 1 Pumphouse rolls stock up to parent BAR Well 1
    let phActId = '';
    await runAs(
      subUserId,
      async () => {
        const res = await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', $3, 'BAR Well 1 Pumphouse', '{"chemicalType":"Calcium Hypochlorite 70%","amountAdded":5,"amountUnit":"kg"}'::jsonb, false)
           returning id`,
          [orgId, subUserId, manilaTodaySql],
        );
        phActId = res.rows[0].id;
      },
      true,
    );
    await setAuthUid(db, null);
    const rolledUpMov = await db.query<{ site_name: string; quantity_delta: string }>(
      `select site_name, quantity_delta::text from consumable_movements where activity_id = $1`,
      [phActId],
    );
    assert.equal(rolledUpMov.rows[0]?.site_name, 'BAR Well 1');
    assert.equal(Number(rolledUpMov.rows[0]?.quantity_delta), -5);
    await db.query(`delete from daily_activities where id = $1`, [phActId]);

    // Re-running 053 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql53);

    // 27b. 054 Pavia Plant PFD process units hierarchy, tank_cleaning support & parent stock rollup
    const sql54 = fs.readFileSync(path.join(MIGRATIONS_DIR, '054_pavia_plant_process_units.sql'), 'utf8');
    await setAuthUid(db, null);
    await db.exec(sql54);

    const locs54 = await db.query<{
      id: string;
      name: string;
      parent_id: string | null;
      area_code: string | null;
      site_type: string;
      tank_type: string;
      is_active: boolean;
    }>(
      `select id, name, parent_id, area_code, site_type, tank_type, is_active from pm_locations where organization_id = $1`,
      [orgId],
    );
    const byName54 = new Map(locs54.rows.map((r) => [r.name, r]));
    const paviaPlantId = byName54.get('Pavia Plant')?.id;
    assert.ok(paviaPlantId);
    assert.equal(byName54.get('Pavia Plant')?.area_code, null);

    const expectedPaviaChildren: Array<[string, string, string]> = [
      ['Pavia Plant Floc Tank 1', 'sedimentation', 'sedimentation'],
      ['Pavia Plant Floc Tank 2', 'sedimentation', 'sedimentation'],
      ['Pavia Plant Floc Tank 3', 'sedimentation', 'sedimentation'],
      ['Pavia Plant Clarifier 1', 'sedimentation', 'sedimentation'],
      ['Pavia Plant Clarifier 2', 'sedimentation', 'sedimentation'],
      ['Pavia Plant Settling Tank 1', 'sedimentation', 'sedimentation'],
      ['Pavia Plant Settling Tank 2', 'sedimentation', 'sedimentation'],
      ['Pavia Plant Product Tank 1', 'tank', 'water_tank'],
      ['Pavia Plant Product Tank 2', 'tank', 'water_tank'],
      ['Pavia Plant Product Tank 3', 'tank', 'water_tank'],
      ['Pavia Plant Product Tank 4', 'tank', 'water_tank'],
    ];
    for (const [childName, expectedSiteType, expectedTankType] of expectedPaviaChildren) {
      const row = byName54.get(childName);
      assert.ok(row, `Expected Pavia Plant child unit "${childName}"`);
      assert.equal(row.parent_id, paviaPlantId);
      assert.equal(row.area_code, null);
      assert.equal(row.site_type, expectedSiteType);
      assert.equal(row.tank_type, expectedTankType);
      assert.equal(row.is_active, true);
    }

    // tank_cleaning succeeds on Clarifier 1 & Product Tank 1; chemical_dosing is rejected on child floc tank
    let paviaClarifierActId = '';
    await runAs(
      subUserId,
      async () => {
        const res = await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'tank_cleaning', $3, 'Pavia Plant Clarifier 1', '{}'::jsonb, false)
           returning id`,
          [orgId, subUserId, manilaTodaySql],
        );
        paviaClarifierActId = res.rows[0].id;
        await assert.rejects(
          () =>
            db.query(
              `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
               values ($1, $2, 'chemical_dosing', $3, 'Pavia Plant Floc Tank 1', '{"pacAmount":1,"pacUnit":"sacks"}'::jsonb, false)`,
              [orgId, subUserId, manilaTodaySql],
            ),
          /only be logged at Pavia Plant/i,
        );
      },
      true,
    );

    // chlorine_refill logged against Pavia Plant Product Tank 1 rolls stock up to Pavia Plant
    let paviaTankClActId = '';
    await runAs(
      subUserId,
      async () => {
        const res = await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', $3, 'Pavia Plant Product Tank 1', '{"chemicalType":"Calcium Hypochlorite 70%","amountAdded":4,"amountUnit":"kg"}'::jsonb, false)
           returning id`,
          [orgId, subUserId, manilaTodaySql],
        );
        paviaTankClActId = res.rows[0].id;
      },
      true,
    );
    await setAuthUid(db, null);
    const paviaRolledUpMov = await db.query<{ site_name: string; quantity_delta: string }>(
      `select site_name, quantity_delta::text from consumable_movements where activity_id = $1`,
      [paviaTankClActId],
    );
    assert.equal(paviaRolledUpMov.rows[0]?.site_name, 'Pavia Plant');
    assert.equal(Number(paviaRolledUpMov.rows[0]?.quantity_delta), -4);
    await db.query(`delete from daily_activities where id in ($1, $2)`, [paviaClarifierActId, paviaTankClActId]);

    // Re-running 054 migration is idempotent
    await setAuthUid(db, null);
    await db.exec(sql54);

    // 27c. 055 Non-destructive seed, genset-safe merge, facility-root capacity & atomic transfer_genset RPC
    const org2LocsBefore55 = await db.query<{ count: string }>(
      `select count(*)::text as count from pm_locations where organization_id = $1`,
      [org2Id],
    );
    const sql55 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '055_non_destructive_seed_and_genset_hardening.sql'),
      'utf8',
    );
    await setAuthUid(db, null);
    // Simulate upgrading an existing 054 database that does not yet have max_active_gensets,
    // then re-apply 056 so 056 triggers/FKs and functions stay in sync.
    const sql56 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '056_location_fks_genset_assignments_and_event_genset_ids.sql'),
      'utf8',
    );
    await db.exec(`alter table pm_locations drop column if exists max_active_gensets;`);
    await db.exec(sql55);
    await db.exec(sql56);

    // 055 must NOT seed BPWI sites into unrelated org2Id
    const org2LocsAfter55 = await db.query<{ count: string }>(
      `select count(*)::text as count from pm_locations where organization_id = $1`,
      [org2Id],
    );
    assert.equal(org2LocsAfter55.rows[0]?.count, org2LocsBefore55.rows[0]?.count);

    // Check max_active_gensets defaults (Pavia Plant = 2, Zones/Bulk = 0, BAR Well 1 = 1)
    const capCheck = await db.query<{ name: string; max_active_gensets: number }>(
      `select name, max_active_gensets from pm_locations where organization_id = $1 and name in ('Pavia Plant', 'BAR Phase 1', 'DHP Bulk Meter', 'BAR Well 1') order by name`,
      [orgId],
    );
    const capMap = new Map(capCheck.rows.map((r) => [r.name, r.max_active_gensets]));
    assert.equal(capMap.get('Pavia Plant'), 2);
    assert.equal(capMap.get('BAR Well 1'), 1);
    assert.equal(capMap.get('BAR Phase 1'), 0);
    assert.equal(capMap.get('DHP Bulk Meter'), 0);

    // Non-destructive seed preserves admin edits (reactivating PRR Well 2 & custom notes)
    await db.query(
      `update pm_locations set is_active = true, notes = 'Rehabilitated by admin' where organization_id = $1 and name = 'PRR Well 2'`,
      [orgId],
    );
    await db.query(`select seed_bpwi_site_topology($1::uuid)`, [orgId]);
    const prr2AfterSeed = await db.query<{ is_active: boolean; notes: string }>(
      `select is_active, notes from pm_locations where organization_id = $1 and name = 'PRR Well 2'`,
      [orgId],
    );
    assert.equal(prr2AfterSeed.rows[0]?.is_active, true);
    assert.equal(prr2AfterSeed.rows[0]?.notes, 'Rehabilitated by admin');
    await db.query(
      `update pm_locations set is_active = false, notes = 'Inactive deep well' where organization_id = $1 and name = 'PRR Well 2'`,
      [orgId],
    );

    // State invariants: active with null location rejected; under_repair with location rejected; zone rejected; inactive rejected
    await setAuthUid(db, adminId);
    await assert.rejects(
      () =>
        db.query(
          `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD1', 'active', null)`,
          [orgId],
        ),
      /gensets_status_location_chk|assigned to a host site/i,
    );
    await assert.rejects(
      () =>
        db.query(
          `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD2', 'under_repair', 'BAR Well 1')`,
          [orgId],
        ),
      /gensets_status_location_chk/i,
    );
    await assert.rejects(
      () =>
        db.query(
          `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD3', 'active', 'BAR Phase 1')`,
          [orgId],
        ),
      /cannot host a genset/i,
    );
    await assert.rejects(
      () =>
        db.query(
          `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD4', 'active', 'PRR Well 2')`,
          [orgId],
        ),
      /inactive and cannot host/i,
    );

    // Facility-root capacity: BAR Well 1 + BAR Well 1 Pumphouse share root limit = 1
    const gsBar1 = await db.query<{ id: string }>(
      `insert into gensets (organization_id, control_no, kva_rating, status, current_location)
       values ($1, 'GS-BAR1', '80 kVA', 'active', 'BAR Well 1') returning id`,
      [orgId],
    );
    const gsBar1Id = gsBar1.rows[0].id;
    await assert.rejects(
      () =>
        db.query(
          `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAR1B', 'active', 'BAR Well 1 Pumphouse')`,
          [orgId],
        ),
      /already has 1 active genset\(s\)/i,
    );

    // Pavia Plant supports 2 active gensets and rejects a 3rd
    const gsPav1 = await db.query<{ id: string }>(
      `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-PAV1', 'active', 'Pavia Plant') returning id`,
      [orgId],
    );
    const gsPav2 = await db.query<{ id: string }>(
      `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-PAV2', 'active', 'Pavia Plant') returning id`,
      [orgId],
    );
    await assert.rejects(
      () =>
        db.query(
          `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-PAV3', 'active', 'Pavia Plant')`,
          [orgId],
        ),
      /already has 2 active genset\(s\)/i,
    );

    // Atomic transfer_genset RPC: operator rejected (RBAC), backdated move + status-only transition as admin + immutable genset_transfers + blocked hard-delete
    const backdatedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await assert.rejects(
      () =>
        runAs(
          subUserId,
          () =>
            db.query(
              `select transfer_genset($1::uuid, 'BAR Well 2', 'active', $2::timestamptz, 'Unauthorized op move')`,
              [gsBar1Id, backdatedAt],
            ),
        ),
      /Only admins, schedulers, or granted department heads can transfer gensets/i,
    );

    const trRpc1 = await runAs(
      adminId,
      async () =>
        (
          await db.query<{ transfer_genset: { changed: boolean; transfer_id: string } }>(
            `select transfer_genset($1::uuid, 'BAR Well 2', 'active', $2::timestamptz, 'Scheduled backup swap')`,
            [gsBar1Id, backdatedAt],
          )
        ).rows[0].transfer_genset,
      true,
    );
    assert.equal(trRpc1.changed, true);
    assert.ok(trRpc1.transfer_id);

    const trRow1 = await db.query<{ from_location: string; to_location: string; from_status: string; to_status: string; reason: string }>(
      `select from_location, to_location, from_status, to_status, reason from genset_transfers where id = $1`,
      [trRpc1.transfer_id],
    );
    assert.deepEqual(trRow1.rows[0], {
      from_location: 'BAR Well 1',
      to_location: 'BAR Well 2',
      from_status: 'active',
      to_status: 'active',
      reason: 'Scheduled backup swap',
    });

    // Status change (active -> under_repair) clears current_location & logs status transition atomically
    const trRpc2 = await runAs(
      adminId,
      async () =>
        (
          await db.query<{ transfer_genset: { changed: boolean; transfer_id: string; genset: { status: string; current_location: string | null } } }>(
            `select transfer_genset($1::uuid, null, 'under_repair', now(), 'Alternator fault')`,
            [gsBar1Id],
          )
        ).rows[0].transfer_genset,
      true,
    );
    assert.equal(trRpc2.genset.status, 'under_repair');
    assert.equal(trRpc2.genset.current_location, null);

    // Direct client UPDATE / DELETE on genset_transfers is denied (even for admins)
    await setAuthUid(db, adminId);
    await db.exec('begin; set local role authenticated;');
    await assert.rejects(
      () => db.query(`update genset_transfers set reason = 'Tampered' where id = $1`, [trRpc1.transfer_id]),
      /permission denied|row-level security/i,
    );
    await db.exec('rollback;');
    await db.exec('begin; set local role authenticated;');
    await assert.rejects(
      () => db.query(`delete from genset_transfers where id = $1`, [trRpc1.transfer_id]),
      /permission denied|row-level security/i,
    );
    await db.exec('rollback;');

    // Hard-deleting a genset with history is blocked; deleting an unused genset without history succeeds
    await setAuthUid(db, adminId);
    await assert.rejects(
      () => db.query(`delete from gensets where id = $1`, [gsBar1Id]),
      /relocation or status history|Set its status to Retired/i,
    );
    await db.query(`delete from gensets where id = $1`, [gsPav2.rows[0].id]);

    // Genset-safe merge_pm_location: updates gensets + transfers and rejects capacity overflow
    const legMergeSrc = await db.query<{ id: string }>(
      `insert into pm_locations (organization_id, name, sort_order, site_type) values ($1, 'Temp Merge Well', 200, 'well') returning id`,
      [orgId],
    );
    const bar3Loc = await db.query<{ id: string }>(
      `select id from pm_locations where organization_id = $1 and name = 'BAR Well 3'`,
      [orgId],
    );
    const bar4Loc = await db.query<{ id: string }>(
      `select id from pm_locations where organization_id = $1 and name = 'BAR Well 4'`,
      [orgId],
    );
    const gsMergeUnit = await db.query<{ id: string }>(
      `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-MERGE', 'active', 'Temp Merge Well') returning id`,
      [orgId],
    );
    const gsBar4Unit = await db.query<{ id: string }>(
      `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAR4', 'active', 'BAR Well 4') returning id`,
      [orgId],
    );

    // Merging Temp Merge Well into BAR Well 3 updates GS-MERGE cleanly with 0 fake transfer rows
    const trCountBeforeMerge = await db.query<{ count: string }>(
      `select count(*)::text as count from genset_transfers where genset_id = $1`,
      [gsMergeUnit.rows[0].id],
    );
    const mergeGsRes = await runAs(
      adminId,
      async () =>
        (
          await db.query<{ merge_pm_location: { gensets_updated: number; target_name: string } }>(
            `select merge_pm_location($1::uuid, $2::uuid)`,
            [legMergeSrc.rows[0].id, bar3Loc.rows[0].id],
          )
        ).rows[0].merge_pm_location,
      true,
    );
    assert.equal(mergeGsRes.gensets_updated, 1);
    assert.equal(mergeGsRes.target_name, 'BAR Well 3');
    const trCountAfterMerge = await db.query<{ count: string }>(
      `select count(*)::text as count from genset_transfers where genset_id = $1`,
      [gsMergeUnit.rows[0].id],
    );
    assert.equal(trCountAfterMerge.rows[0]?.count, trCountBeforeMerge.rows[0]?.count);

    // Merging BAR Well 3 (GS-MERGE) into occupied BAR Well 4 (GS-BAR4) is rejected for capacity > 1
    await assert.rejects(
      () =>
        runAs(
          adminId,
          () => db.query(`select merge_pm_location($1::uuid, $2::uuid)`, [bar3Loc.rows[0].id, bar4Loc.rows[0].id]),
          true,
        ),
      /exceed target facility capacity/i,
    );

    // Cleanup test gensets
    await setAuthUid(db, null);
    await db.query(`delete from gensets where id in ($1, $2, $3)`, [
      gsPav1.rows[0].id,
      gsMergeUnit.rows[0].id,
      gsBar4Unit.rows[0].id,
    ]);
    await db.query(`update gensets set status = 'retired', current_location = null where id = $1`, [gsBar1Id]);

    // Re-running 055 migration is idempotent
    await db.exec(sql55);

    // 27d. 056 Location FKs, pm_task_locations, rename propagation, temporal genset_assignments/swap & event-time genset_id
    await setAuthUid(db, null);
    await db.exec(sql56);

    // Dual-write location_id + backfill + rename propagation across all tables without fake transfers
    const renSrc = await db.query<{ id: string }>(
      `insert into pm_locations (organization_id, name, sort_order, site_type)
       values ($1, 'Rename Well Old', 210, 'well') returning id`,
      [orgId],
    );
    const renSrcId = renSrc.rows[0].id;
    const gsSwapA = await db.query<{ id: string; location_id: string | null }>(
      `insert into gensets (organization_id, control_no, kva_rating, status, current_location)
       values ($1, 'GS-SWAPA', '90 kVA', 'active', 'Rename Well Old') returning id, location_id`,
      [orgId],
    );
    assert.equal(gsSwapA.rows[0]?.location_id, renSrcId);

    const renPm = await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, activity_type, title, locations, asset, scheduled_date, status)
       values ($1, 'GENSET', 'Genset Weekly PMS', array['Rename Well Old'], 'GS-OLD', $2, 'planned') returning id`,
      [orgId, manilaTodaySql],
    );
    const ptlCheck = await db.query<{ location_id: string }>(
      `select location_id from pm_task_locations where pm_task_id = $1`,
      [renPm.rows[0].id],
    );
    assert.equal(ptlCheck.rows[0]?.location_id, renSrcId);

    // Rename 'Rename Well Old' -> 'Rename Well New' and confirm propagation + 0 fake transfers
    await setAuthUid(db, adminId);
    await db.query(`update pm_locations set name = 'Rename Well New' where id = $1`, [renSrcId]);
    await setAuthUid(db, null);

    const renamedGs = await db.query<{ current_location: string; location_id: string | null }>(
      `select current_location, location_id from gensets where id = $1`,
      [gsSwapA.rows[0].id],
    );
    assert.equal(renamedGs.rows[0]?.current_location, 'Rename Well New');
    assert.equal(renamedGs.rows[0]?.location_id, renSrcId);

    const renamedPm = await db.query<{ locations: string[] }>(
      `select locations from pm_tasks where id = $1`,
      [renPm.rows[0].id],
    );
    assert.deepEqual(renamedPm.rows[0]?.locations, ['Rename Well New']);

    const renamedTrCount = await db.query<{ count: string }>(
      `select count(*)::text as count from genset_transfers where genset_id = $1`,
      [gsSwapA.rows[0].id],
    );
    assert.equal(renamedTrCount.rows[0]?.count, '0');

    // Second active genset at BAR Well 5 -> direct atomic swap_gensets(GS-SWAPA, GS-SWAPB) without yard staging
    const gsSwapB = await db.query<{ id: string }>(
      `insert into gensets (organization_id, control_no, kva_rating, status, current_location)
       values ($1, 'GS-SWAPB', '120 kVA', 'active', 'BAR Well 5') returning id`,
      [orgId],
    );
    const tBeforeSwap = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const tAtSwap = new Date(Date.now() - 2 * 86_400_000).toISOString();

    // First anchor GS-SWAPA & GS-SWAPB at earlier timestamp cleanly via backdated initial assignment or direct swap
    // Note: since neither has prior transfers, swap_gensets shifts seed rows before tAtSwap cleanly
    const swapRes = await runAs(
      adminId,
      async () =>
        (
          await db.query<{ swap_gensets: { genset_a: { current_location: string }; genset_b: { current_location: string } } }>(
            `select swap_gensets($1::uuid, $2::uuid, $3::timestamptz, 'Load balancing swap')`,
            [gsSwapA.rows[0].id, gsSwapB.rows[0].id, tAtSwap],
          )
        ).rows[0].swap_gensets,
      true,
    );
    assert.equal(swapRes.genset_a.current_location, 'BAR Well 5');
    assert.equal(swapRes.genset_b.current_location, 'Rename Well New');

    // Backdated overlapping transfer onto BAR Well 5 (which already held GS-SWAPB before tAtSwap and GS-SWAPA after tAtSwap) MUST be rejected by deferred trigger
    const gsOverlap = await db.query<{ id: string }>(
      `insert into gensets (organization_id, control_no, status, current_location)
       values ($1, 'GS-OVERLAP', 'active', 'BAR Well 3') returning id`,
      [orgId],
    );
    await assert.rejects(
      () =>
        runAs(
          adminId,
          () =>
            db.query(
              `select transfer_genset($1::uuid, 'BAR Well 5', 'active', $2::timestamptz, 'Invalid backdated overlap')`,
              [gsOverlap.rows[0].id, tBeforeSwap],
            ),
          true,
        ),
      /already has 1 active genset\(s\)/i,
    );

    // Event-time genset_id + offline stale roster reconciliation on daily_activities
    // Log activity occurring BEFORE swap at BAR Well 5 while passing stale post-swap (GS-SWAPA, genset_assigned_at < effective_from) or null genset_id
    await setAuthUid(db, null);
    const staleActRes = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string; genset_id: string | null; location_id: string | null }>(
            `insert into daily_activities (
               organization_id, logged_by, activity_type, activity_date, started_at, completed_at,
               site_or_well, genset_id, genset_assigned_at, is_sample
             ) values (
               $1, $2, 'genset_monitoring', $3, $4::timestamptz, $4::timestamptz,
               'BAR Well 5', $5::uuid, $6::timestamptz, false
             ) returning id, genset_id, location_id`,
            [
              orgId,
              subUserId,
              manilaTodaySql,
              new Date(Date.now() - 86_400_000).toISOString(), // 1 day ago (after tAtSwap -> GS-SWAPA is at BAR Well 5)
              gsSwapB.rows[0].id, // stale cached unit from before swap
              new Date(Date.now() - 10 * 86_400_000).toISOString(), // older roster snapshot
            ],
          )
        ).rows[0],
      true,
    );
    assert.equal(staleActRes.genset_id, gsSwapA.rows[0].id, 'Expected stale offline genset_id to reconcile to GS-SWAPA at event time');
    assert.ok(staleActRes.location_id);

    // Operator closing GENSET PM task after swap resolves completion-time GS-SWAPA & updates asset tag despite trg_enforce_operator_pm_update!
    const pmDoneAfterSwap = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ completed_genset_id: string | null; asset: string | null }>(
            `update pm_tasks
                set status = 'done',
                    completed_at = $2,
                    completed_by_operator_ids = array[$3::uuid]
              where id = $1
              returning completed_genset_id, asset`,
            [renPm.rows[0].id, manilaTodaySql, subOpId],
          )
        ).rows[0],
      true,
    );
    assert.equal(pmDoneAfterSwap.completed_genset_id, gsSwapB.rows[0].id);
    assert.equal(pmDoneAfterSwap.asset, 'GS-SWAPB (120 kVA)');

    // Deleting a genset referenced by daily_activities or PM completions is blocked; retiring succeeds
    await setAuthUid(db, adminId);
    await assert.rejects(
      () => db.query(`delete from gensets where id = $1`, [gsSwapA.rows[0].id]),
      /Cannot delete genset/i,
    );

    // Cleanup 056 test records
    await setAuthUid(db, null);
    await db.query(`delete from daily_activities where id = $1`, [staleActRes.id]);
    await db.query(`delete from pm_tasks where id = $1`, [renPm.rows[0].id]);
    await db.query(`delete from gensets where id = $1`, [gsOverlap.rows[0].id]);
    await db.query(`update gensets set status = 'retired', current_location = null, location_id = null where id in ($1, $2)`, [
      gsSwapA.rows[0].id,
      gsSwapB.rows[0].id,
    ]);
    await db.query(`delete from pm_locations where id = $1`, [renSrcId]);

    // Re-running 056 migration is idempotent
    await db.exec(sql56);

    // 27e. Migration 057: Pavia Plant configurable meter labels, custom_meters, and Belcy Bldg. 1" Commercial tap
    const sql57 = fs.readFileSync(path.join(MIGRATIONS_DIR, '057_pavia_plant_meters.sql'), 'utf8');
    await setAuthUid(db, null);
    await db.exec(sql57);

    await runAs(
      adminId,
      async () => {
        await db.query(
          `insert into pavia_plant_config (
             organization_id, belcy_meter_serial, meter_labels, custom_meters
           ) values ($1, 'BLC-001', $2::jsonb, $3::jsonb)
           on conflict (organization_id) do update
             set belcy_meter_serial = excluded.belcy_meter_serial,
                 meter_labels = excluded.meter_labels,
                 custom_meters = excluded.custom_meters`,
          [
            orgId,
            JSON.stringify({ intake_raw_m3: 'Intake Main 8"' }),
            JSON.stringify([{ key: 'custom_cip_rinse', name: 'CIP Rinse', unit: 'm³', isActive: true, sortOrder: 10 }]),
          ],
        );
      },
      true,
    );

    const paviaCfg057 = await db.query<{
      belcy_meter_serial: string | null;
      meter_labels: Record<string, string>;
      custom_meters: Array<{ key: string }>;
    }>(`select belcy_meter_serial, meter_labels, custom_meters from pavia_plant_config where organization_id = $1`, [
      orgId,
    ]);
    assert.equal(paviaCfg057.rows[0]?.belcy_meter_serial, 'BLC-001');
    assert.equal(paviaCfg057.rows[0]?.meter_labels?.intake_raw_m3, 'Intake Main 8"');
    assert.equal(paviaCfg057.rows[0]?.custom_meters?.[0]?.key, 'custom_cip_rinse');

    // Operator logs draft reading with Belcy 1" & custom meter readings; negative or non-object values fail
    const paviaRead057 = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into pavia_plant_daily_readings (
               organization_id, reading_date, power_meter_kwh, intake_raw_m3, pre_mmf_m3,
               post_bf_product_m3, belcy_commercial_m3, distribution_m3, free_water_m3, custom_meter_readings
             ) values ($1, '2026-12-29', 150, 1200, 1150, 1100, 24.5, 950, 40, '{"custom_cip_rinse": 15.5}'::jsonb)
             returning id`,
            [orgId],
          )
        ).rows[0].id,
      true,
    );

    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `update pavia_plant_daily_readings set belcy_commercial_m3 = -1 where id = $1`,
            [paviaRead057],
          ),
        ),
      /belcy_commercial_m3|check constraint/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `update pavia_plant_daily_readings set custom_meter_readings = '[]'::jsonb where id = $1`,
            [paviaRead057],
          ),
        ),
      /custom_meter_readings must be a JSON object|pavia_plant_daily_readings_custom_obj_chk/i,
    );

    // Operator can edit unverified row, then after mgr1 verifies, operator cannot edit Belcy or custom readings
    await runAs(
      subUserId,
      () =>
        db.query(
          `update pavia_plant_daily_readings
              set belcy_commercial_m3 = 26, custom_meter_readings = '{"custom_cip_rinse": 18}'::jsonb
            where id = $1`,
          [paviaRead057],
        ),
      true,
    );
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update pavia_plant_daily_readings set verified_by = $2, verified_at = now() where id = $1`,
          [paviaRead057, mgr1Id],
        ),
      true,
    );
    await runAs(
      subUserId,
      () =>
        db.query(
          `update pavia_plant_daily_readings set belcy_commercial_m3 = 30 where id = $1`,
          [paviaRead057],
        ),
      true,
    );
    await setAuthUid(db, null);
    const afterOpVerifiedCheck = await db.query<{ belcy_commercial_m3: string }>(
      `select belcy_commercial_m3::text from pavia_plant_daily_readings where id = $1`,
      [paviaRead057],
    );
    assert.equal(Number(afterOpVerifiedCheck.rows[0]?.belcy_commercial_m3), 26);
    await db.query(`delete from pavia_plant_daily_readings where id = $1`, [paviaRead057]);
    await db.exec(sql57);

    // 27f. Migration 058: User profile signatures, save_my_signature() RPC & report/activity signature stamps
    const sql58 = fs.readFileSync(path.join(MIGRATIONS_DIR, '058_user_signatures_and_report_stamps.sql'), 'utf8');
    await setAuthUid(db, null);
    await db.exec(sql58);
    const validPngSig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const validWebpSig = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

    // save_my_signature saves caller signature cleanly, clears on null, and rejects invalid formats or >200 KB payloads
    const saveOpRes = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ save_my_signature: { saved: boolean; signature_updated_at: string | null } }>(
            `select save_my_signature($1)`,
            [validPngSig],
          )
        ).rows[0].save_my_signature,
      true,
    );
    assert.equal(saveOpRes.saved, true);
    assert.ok(saveOpRes.signature_updated_at);

    await setAuthUid(db, null);
    const profAfterOpSave = await db.query<{ id: string; signature_data: string | null }>(
      `select id, signature_data from user_profiles where id in ($1, $2)`,
      [subUserId, mgr1Id],
    );
    assert.equal(profAfterOpSave.rows.find((r) => r.id === subUserId)?.signature_data, validPngSig);
    assert.equal(profAfterOpSave.rows.find((r) => r.id === mgr1Id)?.signature_data ?? null, null);

    await assert.rejects(
      () => runAs(subUserId, () => db.query(`select save_my_signature('data:image/svg+xml;base64,PHN2Zz4=')`)),
      /PNG or WebP/i,
    );
    await assert.rejects(
      () => runAs(subUserId, () => db.query(`select save_my_signature($1)`, [`data:image/png;base64,${'A'.repeat(200010)}`])),
      /PNG or WebP/i,
    );

    const clearOpRes = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ save_my_signature: { saved: boolean; signature_updated_at: string | null } }>(
            `select save_my_signature(null)`,
          )
        ).rows[0].save_my_signature,
      true,
    );
    assert.equal(clearOpRes.saved, false);
    assert.equal(clearOpRes.signature_updated_at, null);

    await runAs(mgr1Id, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);

    // accomplishment_reports: submitter can stamp prepared_signature_data, cannot forge checked_signature_data; returning clears checked_signature_data
    const rep058Id = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into accomplishment_reports (
               organization_id, report_date, submitted_by, assigned_head_id, status, prepared_signature_data
             ) values ($1, '2026-12-29', $2, $3, 'draft', $4) returning id`,
            [orgId, subUserId, mgr1Id, validPngSig],
          )
        ).rows[0].id,
      true,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `update accomplishment_reports set checked_signature_data = $2 where id = $1`,
            [rep058Id, validWebpSig],
          ),
        ),
      /review fields/i,
    );
    await runAs(
      subUserId,
      () => db.query(`update accomplishment_reports set status = 'submitted' where id = $1`, [rep058Id]),
      true,
    );
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update accomplishment_reports
              set status = 'checked', checked_by = $2, checked_at = now(), checked_signature_data = $3
            where id = $1`,
          [rep058Id, mgr1Id, validWebpSig],
        ),
      true,
    );
    await setAuthUid(db, null);
    const checkedRepRow = await db.query<{ checked_signature_data: string | null }>(
      `select checked_signature_data from accomplishment_reports where id = $1`,
      [rep058Id],
    );
    assert.equal(checkedRepRow.rows[0]?.checked_signature_data, validWebpSig);

    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update accomplishment_reports
              set status = 'returned', head_remarks = 'Recheck readings', checked_by = null, checked_at = null, checked_signature_data = null
            where id = $1`,
          [rep058Id],
        ),
      true,
    );
    await setAuthUid(db, null);
    const returnedRepRow = await db.query<{ checked_signature_data: string | null }>(
      `select checked_signature_data from accomplishment_reports where id = $1`,
      [rep058Id],
    );
    assert.equal(returnedRepRow.rows[0]?.checked_signature_data ?? null, null);
    await db.query(`delete from accomplishment_reports where id = $1`, [rep058Id]);

    // daily_activities: operator can stamp prepared_signature_data, cannot forge verified_signature_data; self-undo & flagging clear verified_signature_data
    const act058Id = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (
               organization_id, logged_by, activity_type, activity_date, site_or_well, status, prepared_signature_data, is_sample
             ) values ($1, $2, 'backwash', $3, 'Pavia Plant', 'submitted', $4, false) returning id`,
            [orgId, subUserId, manilaTodaySql, validPngSig],
          )
        ).rows[0].id,
      true,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(`update daily_activities set verified_signature_data = $2 where id = $1`, [act058Id, validWebpSig]),
        ),
      /verification fields/i,
    );

    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update daily_activities
              set status = 'verified', verified_by = $2, verified_at = now(), verified_signature_data = $3
            where id = $1`,
          [act058Id, mgr1Id, validWebpSig],
        ),
      true,
    );
    // Mgr self-undo within 10m resets verified_signature_data
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update daily_activities
              set status = 'submitted', verified_by = null, verified_at = null, review_note = null, verified_signature_data = null
            where id = $1`,
          [act058Id],
        ),
      true,
    );
    await setAuthUid(db, null);
    const undoneActRow = await db.query<{ status: string; verified_signature_data: string | null }>(
      `select status, verified_signature_data from daily_activities where id = $1`,
      [act058Id],
    );
    assert.equal(undoneActRow.rows[0]?.status, 'submitted');
    assert.equal(undoneActRow.rows[0]?.verified_signature_data ?? null, null);

    // Scheduler verifies with signature, then flags and trigger clears verified_signature_data
    await runAs(
      schedUserId,
      () =>
        db.query(
          `update daily_activities
              set status = 'verified', verified_by = $2, verified_at = now(), verified_signature_data = $3
            where id = $1`,
          [act058Id, schedUserId, validWebpSig],
        ),
      true,
    );
    await runAs(
      schedUserId,
      () =>
        db.query(
          `update daily_activities
              set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Photo blurry', verified_signature_data = null
            where id = $1`,
          [act058Id, schedUserId],
        ),
      true,
    );
    await setAuthUid(db, null);
    const flaggedActRow = await db.query<{ status: string; verified_signature_data: string | null }>(
      `select status, verified_signature_data from daily_activities where id = $1`,
      [act058Id],
    );
    assert.equal(flaggedActRow.rows[0]?.status, 'flagged');
    assert.equal(flaggedActRow.rows[0]?.verified_signature_data ?? null, null);

    await db.query(`delete from daily_activities where id = $1`, [act058Id]);
    await db.query(`update user_profiles set signature_data = null, signature_updated_at = null where id in ($1, $2)`, [
      subUserId,
      mgr1Id,
    ]);
    await db.exec(sql58);

    // 27g. Migration 059: Private `user_signatures` isolation, server-bound stamps, and post-submission immutability
    const sql59 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '059_server_bound_signatures_and_private_table.sql'),
      'utf8',
    );
    // Seed a legacy `user_profiles.signature_data` value to verify backfill + column drop
    await setAuthUid(db, null);
    await db.query(
      `update user_profiles set signature_data = $2, signature_updated_at = now() where id = $1`,
      [subUserId, validPngSig],
    );
    await db.exec(sql59);

    const droppedSigCols = await db.query<{ column_name: string }>(
      `select column_name
         from information_schema.columns
        where table_schema = 'public'
          and table_name = 'user_profiles'
          and column_name in ('signature_data', 'signature_updated_at')`,
    );
    assert.equal(droppedSigCols.rows.length, 0, '059 must drop signature columns from org-readable user_profiles');

    const backfilledSubSig = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ signature_data: string | null }>(
            `select signature_data from public.user_signatures where user_id = $1`,
            [subUserId],
          )
        ).rows[0]?.signature_data ?? null,
      true,
    );
    assert.equal(backfilledSubSig, validPngSig, '059 must backfill signature_data into user_signatures');

    // Owner-only RLS isolation on `user_signatures`: colleagues AND admins cannot read another user's signature
    await runAs(mgr1Id, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);
    await runAs(adminId, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);

    const subReadsMgrSig = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ user_id: string }>(
            `select user_id from public.user_signatures where user_id = $1`,
            [mgr1Id],
          )
        ).rows,
      true,
    );
    assert.equal(subReadsMgrSig.length, 0, 'Operator must not read colleague or manager signature');

    const adminReadsMgrSig = await runAs(
      adminId,
      async () =>
        (
          await db.query<{ user_id: string }>(
            `select user_id from public.user_signatures where user_id = $1`,
            [mgr1Id],
          )
        ).rows,
      true,
    );
    assert.equal(adminReadsMgrSig.length, 0, 'Even admin must not read another user signature directly');

    // `daily_activities`: forged prepared/verified signatures are overwritten from caller's `user_signatures` & locked on submit
    const act059Id = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (
               organization_id, logged_by, activity_type, activity_date, site_or_well, status, prepared_signature_data, is_sample
             ) values ($1, $2, 'backwash', $3, 'Pavia Plant', 'submitted', $4, false) returning id`,
            [orgId, subUserId, manilaTodaySql, validWebpSig],
          )
        ).rows[0].id,
      true,
    );
    await setAuthUid(db, null);
    const insertedAct059 = (
      await db.query<{ prepared_signature_data: string | null }>(
        `select prepared_signature_data from daily_activities where id = $1`,
        [act059Id],
      )
    ).rows[0];
    assert.equal(
      insertedAct059?.prepared_signature_data,
      validPngSig,
      'prepared_signature_data on insert must bind to caller saved profile signature, ignoring forged client payload',
    );

    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(`update daily_activities set prepared_signature_data = null where id = $1`, [act059Id]),
        ),
      /cannot be modified after submission/i,
    );
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(`update daily_activities set prepared_signature_data = $2 where id = $1`, [
            act059Id,
            validWebpSig,
          ]),
        ),
      /read-only/i,
    );
    await assert.rejects(
      () =>
        runAs(adminId, () =>
          db.query(`update daily_activities set prepared_signature_data = $2 where id = $1`, [
            act059Id,
            validWebpSig,
          ]),
        ),
      /cannot be modified after submission/i,
    );

    // Verifier stamping binds verified_by and verified_signature_data to auth.uid()
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update daily_activities
              set status = 'verified', verified_by = $2, verified_at = now(), verified_signature_data = $3
            where id = $1`,
          [act059Id, adminId, validPngSig],
        ),
      true,
    );
    await setAuthUid(db, null);
    const verifiedAct059 = (
      await db.query<{ verified_by: string | null; verified_signature_data: string | null }>(
        `select verified_by, verified_signature_data from daily_activities where id = $1`,
        [act059Id],
      )
    ).rows[0];
    assert.equal(verifiedAct059?.verified_by, mgr1Id, 'verified_by must bind to caller auth.uid()');
    assert.equal(
      verifiedAct059?.verified_signature_data,
      validWebpSig,
      'verified_signature_data must come from caller user_signatures',
    );

    // Flagging clears verified_signature_data; owner editing while flagged binds to owner's current (cleared) signature
    await runAs(
      adminId,
      () =>
        db.query(
          `update daily_activities
              set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Retake'
            where id = $1`,
          [act059Id, adminId],
        ),
      true,
    );
    await runAs(subUserId, () => db.query(`select save_my_signature(null)`), true);
    await runAs(
      subUserId,
      () =>
        db.query(
          `update daily_activities
              set status = 'submitted', prepared_signature_data = $2
            where id = $1`,
          [act059Id, validWebpSig],
        ),
      true,
    );
    await setAuthUid(db, null);
    const resubmittedAct059 = (
      await db.query<{ prepared_signature_data: string | null; verified_signature_data: string | null }>(
        `select prepared_signature_data, verified_signature_data from daily_activities where id = $1`,
        [act059Id],
      )
    ).rows[0];
    assert.equal(resubmittedAct059?.verified_signature_data ?? null, null);
    assert.equal(
      resubmittedAct059?.prepared_signature_data ?? null,
      null,
      'When caller has no saved profile signature, submitted prepared_signature_data cannot be spoofed',
    );
    await db.query(`delete from daily_activities where id = $1`, [act059Id]);

    // `accomplishment_reports`: forged prepared & checked stamps are overridden server-side and locked after submission
    await runAs(subUserId, () => db.query(`select save_my_signature($1)`, [validPngSig]), true);
    const rep059Id = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into accomplishment_reports (
               organization_id, report_date, submitted_by, assigned_head_id, status, prepared_signature_data
             ) values ($1, '2026-12-30', $2, $3, 'draft', $4) returning id`,
            [orgId, subUserId, mgr1Id, validWebpSig],
          )
        ).rows[0].id,
      true,
    );
    await setAuthUid(db, null);
    const draftRep059 = (
      await db.query<{ prepared_signature_data: string | null }>(
        `select prepared_signature_data from accomplishment_reports where id = $1`,
        [rep059Id],
      )
    ).rows[0];
    assert.equal(draftRep059?.prepared_signature_data, validPngSig);

    await runAs(
      subUserId,
      () => db.query(`update accomplishment_reports set status = 'submitted' where id = $1`, [rep059Id]),
      true,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(`update accomplishment_reports set prepared_signature_data = null where id = $1`, [rep059Id]),
        ),
      /cannot be modified after submission/i,
    );

    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update accomplishment_reports
              set status = 'checked', checked_by = $2, checked_at = now(), checked_signature_data = $3
            where id = $1`,
          [rep059Id, adminId, validPngSig],
        ),
      true,
    );
    await setAuthUid(db, null);
    const checkedRep059 = (
      await db.query<{ checked_by: string | null; checked_signature_data: string | null }>(
        `select checked_by, checked_signature_data from accomplishment_reports where id = $1`,
        [rep059Id],
      )
    ).rows[0];
    assert.equal(checkedRep059?.checked_by, mgr1Id);
    assert.equal(checkedRep059?.checked_signature_data, validWebpSig);
    await db.query(`delete from accomplishment_reports where id = $1`, [rep059Id]);

    // `job_orders`: prepared signature bound on creation & locked; completed verifier stamp bound to supervisor only
    const jo059Id = await runAs(
      adminId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into job_orders (
               organization_id, jo_number, title, assigned_operator_ids, created_by, prepared_signature_data, is_sample
             ) values ($1, 'AUTO', 'Sig Guard JO 059', array[$2]::uuid[], $3, $4, false) returning id`,
            [orgId, opId, adminId, validPngSig],
          )
        ).rows[0].id,
      true,
    );
    await setAuthUid(db, null);
    const insertedJo059 = (
      await db.query<{ prepared_signature_data: string | null }>(
        `select prepared_signature_data from job_orders where id = $1`,
        [jo059Id],
      )
    ).rows[0];
    assert.equal(
      insertedJo059?.prepared_signature_data,
      validWebpSig,
      'job_orders prepared_signature_data must bind to adminId saved user_signatures',
    );
    await assert.rejects(
      () =>
        runAs(adminId, () =>
          db.query(`update job_orders set prepared_signature_data = null where id = $1`, [jo059Id]),
        ),
      /cannot be modified after creation/i,
    );

    // Non-supervisor completing JO cannot forge verified_signature_data
    await runAs(
      assignedUserId,
      () =>
        db.query(
          `update job_orders set status = 'completed', verified_signature_data = $2 where id = $1`,
          [jo059Id, validPngSig],
        ),
      true,
    );
    await setAuthUid(db, null);
    const opCompletedJo059 = (
      await db.query<{ verified_signature_data: string | null }>(
        `select verified_signature_data from job_orders where id = $1`,
        [jo059Id],
      )
    ).rows[0];
    assert.equal(
      opCompletedJo059?.verified_signature_data ?? null,
      null,
      'Non-supervisor completing job_order must not stamp verified_signature_data',
    );

    // Reopen as admin and complete as admin -> stamps adminId's saved signature
    await runAs(
      adminId,
      () => db.query(`update job_orders set status = 'in_progress' where id = $1`, [jo059Id]),
      true,
    );
    await runAs(
      adminId,
      () =>
        db.query(
          `update job_orders set status = 'completed', verified_signature_data = $2 where id = $1`,
          [jo059Id, validPngSig],
        ),
      true,
    );
    await setAuthUid(db, null);
    const adminCompletedJo059 = (
      await db.query<{ verified_signature_data: string | null }>(
        `select verified_signature_data from job_orders where id = $1`,
        [jo059Id],
      )
    ).rows[0];
    assert.equal(adminCompletedJo059?.verified_signature_data, validWebpSig);

    // Clean up temporary rows and assert 059 migration idempotency
    await db.query(`delete from job_orders where id = $1`, [jo059Id]);
    await db.query(`delete from public.user_signatures where user_id in ($1, $2, $3)`, [
      subUserId,
      mgr1Id,
      adminId,
    ]);
    await setAuthUid(db, null);
    await db.exec(sql59);

    // 27h. Migration 060: Washed bag filter ready-stock SKUs, washing restocks, and transfers
    const sql60 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '060_washed_bag_filter_inventory.sql'),
      'utf8',
    );
    await setAuthUid(db, null);
    await db.exec(sql60);

    const washedSkusRes = await db.query<{ code: string; unit: string; unit_cost: string }>(
      `select code, unit, unit_cost::text
         from consumable_items
        where organization_id = $1
          and code like 'BAG_FILTER_%_WASHED'
        order by sort_order`,
      [orgId],
    );
    assert.deepEqual(
      washedSkusRes.rows.map((r) => [r.code, r.unit, Number(r.unit_cost)]),
      [
        ['BAG_FILTER_5UM_WASHED', 'pcs', 0],
        ['BAG_FILTER_50UM_WASHED', 'pcs', 0],
        ['BAG_FILTER_100UM_WASHED', 'pcs', 0],
        ['BAG_FILTER_150UM_WASHED', 'pcs', 0],
      ],
    );

    // 1. Washing-only log at Pavia Plant (+6 washed 5 um restocked; 0 new deducted)
    const washOnlyActId = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'bag_filter_replacement', $3, 'Pavia Plant',
               '{"micronRating":"5","newCount":0,"washedCount":0,"washedReturnedCount":6}'::jsonb, false)
             returning id`,
            [orgId, subUserId, manilaTodaySql],
          )
        ).rows[0].id,
      true,
    );
    await setAuthUid(db, null);
    const washOnlyMovs = await db.query<{
      code: string;
      site_name: string;
      movement_type: string;
      quantity_delta: string;
    }>(
      `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
        where cm.activity_id = $1
        order by ci.code`,
      [washOnlyActId],
    );
    assert.deepEqual(
      washOnlyMovs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta)]),
      [['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'activity_delivery', 6]],
    );

    // 2. Combined replacement + washing log at Pavia Plant (-2 new, -3 washed, +4 washed restocked)
    const comboBfActId = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'bag_filter_replacement', $3, 'Pavia Plant',
               '{"micronRating":"5","newCount":2,"washedCount":3,"washedReturnedCount":4,"housings":["BF1","BF2"]}'::jsonb, false)
             returning id`,
            [orgId, subUserId, manilaTodaySql],
          )
        ).rows[0].id,
      true,
    );
    await setAuthUid(db, null);
    const comboBfMovs = await db.query<{
      code: string;
      site_name: string;
      movement_type: string;
      quantity_delta: string;
    }>(
      `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
        where cm.activity_id = $1
        order by ci.code, cm.movement_type desc`,
      [comboBfActId],
    );
    assert.deepEqual(
      comboBfMovs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta)]),
      [
        ['BAG_FILTER_5UM', 'Pavia Plant', 'activity_usage', -2],
        ['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'activity_usage', -3],
        ['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'activity_delivery', 4],
      ],
    );

    // 3. Stock transfer of washed filters (Pavia Plant has net 6 - 3 + 4 = 7 ready washed -> transfer 2 to Wakeboard Plant)
    const washedXferActId = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'stock_transfer', $3, 'Pavia Plant',
               '{"destinationSite":"Wakeboard Plant","items":[{"itemCode":"BAG_FILTER_5UM_WASHED","quantity":2,"packUnit":"pcs"}]}'::jsonb,
               false)
             returning id`,
            [orgId, subUserId, manilaTodaySql],
          )
        ).rows[0].id,
      true,
    );
    await setAuthUid(db, null);
    const washedXferMovs = await db.query<{
      code: string;
      site_name: string;
      movement_type: string;
      quantity_delta: string;
    }>(
      `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
        where cm.activity_id = $1
        order by cm.quantity_delta`,
      [washedXferActId],
    );
    assert.deepEqual(
      washedXferMovs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta)]),
      [
        ['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'transfer_out', -2],
        ['BAG_FILTER_5UM_WASHED', 'Wakeboard Plant', 'transfer_in', 2],
      ],
    );

    // 4. All-zero replacement + wash submission is rejected
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'bag_filter_replacement', $3, 'Pavia Plant',
               '{"micronRating":"5","newCount":0,"washedCount":0,"washedReturnedCount":0}'::jsonb, false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /requires at least 1/i,
    );

    // Clean up temporary rows and assert 060 migration idempotency
    await setAuthUid(db, null);
    await db.query(`delete from daily_activities where id in ($1, $2, $3)`, [
      washOnlyActId,
      comboBfActId,
      washedXferActId,
    ]);
    await db.exec(sql60);

    // 27i. Migration 061: NWRB Water Extraction reporting, source seeding, server-bound signatures & activity sync
    const sql61 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '061_nwrb_water_extraction.sql'),
      'utf8',
    );
    await setAuthUid(db, null);
    await db.exec(sql61);

    const paviaSrcRes = await db.query<{
      id: string;
      source_name: string;
      source_kind: string;
      pavia_meter_column: string | null;
    }>(
      `select id, source_name, source_kind, pavia_meter_column
         from nwrb_sources
        where organization_id = $1
          and lower(btrim(source_name)) = 'pavia plant'`,
      [orgId],
    );
    assert.equal(paviaSrcRes.rows.length, 1);
    assert.equal(paviaSrcRes.rows[0].source_kind, 'surfacewater');
    assert.equal(paviaSrcRes.rows[0].pavia_meter_column, 'intake_raw_m3');

    const well4SrcRes = await db.query<{ id: string; source_kind: string }>(
      `select id, source_kind
         from nwrb_sources
        where organization_id = $1
          and lower(btrim(source_name)) = 'bar well 1'`,
      [orgId],
    );
    assert.equal(well4SrcRes.rows.length, 1);
    assert.equal(well4SrcRes.rows[0].source_kind, 'groundwater');
    const well4SourceId = well4SrcRes.rows[0].id;

    // Non-manager cannot call seed_nwrb_sources_from_locations
    await assert.rejects(
      () => runAs(subUserId, () => db.query(`select seed_nwrb_sources_from_locations($1)`, [orgId])),
      /Only organization managers or admins/i,
    );
    const mgrSeedRes = await runAs(
      mgr1Id,
      () => db.query<{ cnt: number }>(`select seed_nwrb_sources_from_locations($1) as cnt`, [orgId]),
      true,
    );
    assert.equal(mgrSeedRes.rows[0].cnt, 0);

    // RLS: operator cannot mutate permittee, sources, or quarterly submissions
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into nwrb_permittee_profile (organization_id, permittee_name)
             values ($1, 'Unauthorized Inc.')
             on conflict (organization_id) do update set permittee_name = 'Unauthorized Inc.'`,
            [orgId],
          ),
        ),
      /42501|row-level security/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into nwrb_sources (organization_id, source_name, source_kind)
             values ($1, 'Rogue Well', 'groundwater')`,
            [orgId],
          ),
        ),
      /42501|row-level security/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into nwrb_quarterly_submissions (
               organization_id, source_id, report_year, period_key, period_start, period_end, status
             ) values ($1, $2, 2026, 'Q1', '2026-01-01', '2026-03-31', 'draft')`,
            [orgId, well4SourceId],
          ),
        ),
      /42501|row-level security/i,
    );

    // RLS: operator can insert & update monthly readings, but cannot delete
    const opReadingId = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into nwrb_monthly_readings (
               organization_id, source_id, reading_year, reading_month, initial_m3, final_m3, consumption_m3, data_source
             ) values ($1, $2, 2026, 5, null, null, 2995, 'manual')
             returning id`,
            [orgId, well4SourceId],
          )
        ).rows[0].id,
      true,
    );
    const opDeleteRes = await runAs(
      subUserId,
      () => db.query(`delete from nwrb_monthly_readings where id = $1`, [opReadingId]),
      true,
    );
    assert.equal(opDeleteRes.rowCount, 0, 'Operator must not be able to delete NWRB monthly readings');

    // Manager can manage permittee, sources, meter replacements, and quarterly submissions with server-bound signatures
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `insert into nwrb_permittee_profile (organization_id, permittee_name)
           values ($1, 'BALIBAGO WATERWORKS SYSTEM INC.')
           on conflict (organization_id) do update set permittee_name = 'BALIBAGO WATERWORKS SYSTEM INC.'`,
          [orgId],
        ),
      true,
    );
    await runAs(mgr1Id, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);

    const rep061Id = await runAs(
      mgr1Id,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into nwrb_meter_replacements (
               organization_id, source_id, date_replaced, old_serial_no, old_final_reading_m3, new_serial_no, new_initial_reading_m3
             ) values ($1, $2, '2026-06-15', 'OLD-01', 5120, 'NEW-02', 5)
             returning id`,
            [orgId, well4SourceId],
          )
        ).rows[0].id,
      true,
    );

    const sub061Id = await runAs(
      mgr1Id,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into nwrb_quarterly_submissions (
               organization_id, source_id, report_year, period_key, period_start, period_end,
               status, prepared_by_name, submitted_by_name,
               prepared_signature_data, submitted_signature_data, include_digital_signatures
             ) values (
               $1, $2, 2026, 'Q2', '2026-04-01', '2026-06-30',
               'submitted', 'ANDREA FAITH P. GALON', 'ENGR. HERNAN TALAVERA',
               $3, $3, true
             ) returning id`,
            [orgId, well4SourceId, validPngSig],
          )
        ).rows[0].id,
      true,
    );

    await setAuthUid(db, null);
    const storedSub061 = (
      await db.query<{
        prepared_signature_data: string | null;
        submitted_signature_data: string | null;
        prepared_by: string | null;
        submitted_by: string | null;
      }>(
        `select prepared_signature_data, submitted_signature_data, prepared_by, submitted_by
           from nwrb_quarterly_submissions
          where id = $1`,
        [sub061Id],
      )
    ).rows[0];
    assert.equal(storedSub061.prepared_signature_data, validWebpSig, 'NWRB prepared signature must bind to caller signature');
    assert.equal(storedSub061.submitted_signature_data, validWebpSig, 'NWRB submitted signature must bind to caller signature');
    assert.equal(storedSub061.prepared_by, mgr1Id);
    assert.equal(storedSub061.submitted_by, mgr1Id);

    // Prepared signature cannot be altered after status reaches 'submitted'
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(`update nwrb_quarterly_submissions set prepared_signature_data = null where id = $1`, [sub061Id]),
        ),
      /prepared signature cannot be modified after submission/i,
    );

    // Site validation + activity trigger auto-sync for `production_meter_reading`
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
             values ($1, $2, 'production_meter_reading', $3, 'LEG Tank 1', false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /requires a Well or Treatment Plant site/i,
    );

    const meterActId = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (
               organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample
             ) values (
               $1, $2, 'production_meter_reading', $3, 'BAR Well 1',
               '{"initialReadingM3":1000,"finalReadingM3":2880,"directConsumptionM3":1880,"readingYear":2026,"readingMonth":7,"note":"Q3 month-1 check"}'::jsonb,
               false
             ) returning id`,
            [orgId, subUserId, manilaTodaySql],
          )
        ).rows[0].id,
      true,
    );

    await setAuthUid(db, null);
    const syncedReading = (
      await db.query<{
        initial_m3: string | null;
        final_m3: string | null;
        consumption_m3: string | null;
        data_source: string;
        activity_id: string | null;
      }>(
        `select initial_m3::text, final_m3::text, consumption_m3::text, data_source, activity_id
           from nwrb_monthly_readings
          where source_id = $1 and reading_year = 2026 and reading_month = 7`,
        [well4SourceId],
      )
    ).rows[0];
    assert.equal(Number(syncedReading.initial_m3), 1000);
    assert.equal(Number(syncedReading.final_m3), 2880);
    assert.equal(Number(syncedReading.consumption_m3), 1880);
    assert.equal(syncedReading.data_source, 'activity_log');
    assert.equal(syncedReading.activity_id, meterActId);

    // 27i-b. Migration 063: NWRB monthly reading integrity guard.
    // State here: well4 has a SUBMITTED Q2 (Apr-Jun) submission and a June 15 meter replacement.
    const readingRow = async (month: number) => {
      await setAuthUid(db, null);
      return (
        await db.query<{
          initial_m3: string | null;
          final_m3: string | null;
          consumption_m3: string | null;
          logged_by: string | null;
          verified_by: string | null;
          verified_at: string | null;
        }>(
          `select initial_m3::text, final_m3::text, consumption_m3::text, logged_by, verified_by, verified_at::text
             from nwrb_monthly_readings
            where source_id = $1 and reading_year = 2026 and reading_month = $2`,
          [well4SourceId, month],
        )
      ).rows[0];
    };

    // (a) An operator cannot forge verification, spoof logged_by, or store consumption that contradicts the dials.
    await runAs(
      subUserId,
      () =>
        db.query(
          `insert into nwrb_monthly_readings (
             organization_id, source_id, reading_year, reading_month, initial_m3, final_m3, consumption_m3,
             data_source, logged_by, verified_by, verified_at
           ) values ($1, $2, 2026, 8, 100, 160, 999, 'manual', $3, $4, now())`,
          [orgId, well4SourceId, mgr1Id, adminId],
        ),
      true,
    );
    const augInserted = await readingRow(8);
    assert.equal(augInserted.verified_by, null, 'client-supplied verified_by must be ignored on insert');
    assert.equal(augInserted.verified_at, null);
    assert.equal(augInserted.logged_by, subUserId, 'logged_by must be the caller');
    assert.equal(Number(augInserted.consumption_m3), 60, 'consumption must be derived from final - initial');

    // (b) A manager verifies: the stamp is the caller, not the value the client sent.
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update nwrb_monthly_readings set verified_by = $3, verified_at = '2000-01-01'
            where source_id = $1 and reading_year = 2026 and reading_month = $2`,
          [well4SourceId, 8, adminId],
        ),
      true,
    );
    const augVerified = await readingRow(8);
    assert.equal(augVerified.verified_by, mgr1Id);
    assert.ok(augVerified.verified_at && !augVerified.verified_at.startsWith('2000-01-01'));

    // (c) An operator cannot un-verify or re-stamp ...
    await runAs(
      subUserId,
      () =>
        db.query(
          `update nwrb_monthly_readings set verified_by = null, verified_at = null
            where source_id = $1 and reading_year = 2026 and reading_month = 8`,
          [well4SourceId],
        ),
      true,
    );
    assert.equal((await readingRow(8)).verified_by, mgr1Id);

    // ... and editing the values clears the verification and re-derives consumption.
    await runAs(
      subUserId,
      () =>
        db.query(
          `update nwrb_monthly_readings set final_m3 = 170
            where source_id = $1 and reading_year = 2026 and reading_month = 8`,
          [well4SourceId],
        ),
      true,
    );
    const augEdited = await readingRow(8);
    assert.equal(augEdited.verified_by, null, 'editing values must clear verification');
    assert.equal(Number(augEdited.consumption_m3), 70);

    // (d) A month with a meter replacement keeps the client's split total (October here).
    await setAuthUid(db, null);
    await db.query(
      `insert into nwrb_meter_replacements (organization_id, source_id, date_replaced)
       values ($1, $2, '2026-10-10')`,
      [orgId, well4SourceId],
    );
    await runAs(
      subUserId,
      () =>
        db.query(
          `insert into nwrb_monthly_readings (
             organization_id, source_id, reading_year, reading_month, initial_m3, final_m3, consumption_m3, data_source
           ) values ($1, $2, 2026, 10, 100, 160, 55, 'manual')`,
          [orgId, well4SourceId],
        ),
      true,
    );
    assert.equal(Number((await readingRow(10)).consumption_m3), 55, 'meter-replacement months are not re-derived');

    // (e) Locked months (Q2 is submitted): direct writes are rejected, verification is still allowed.
    await setAuthUid(db, null);
    // (the operator's May row from the RLS check above already exists; service role may still set a known value)
    await db.query(
      `update nwrb_monthly_readings set consumption_m3 = 3000
        where source_id = $1 and reading_year = 2026 and reading_month = 5`,
      [well4SourceId],
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `update nwrb_monthly_readings set consumption_m3 = 1
              where source_id = $1 and reading_year = 2026 and reading_month = 5`,
            [well4SourceId],
          ),
        ),
      /locked/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into nwrb_monthly_readings (organization_id, source_id, reading_year, reading_month, consumption_m3, data_source)
             values ($1, $2, 2026, 4, 10, 'manual')`,
            [orgId, well4SourceId],
          ),
        ),
      /locked/i,
    );
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(
            `delete from nwrb_monthly_readings where source_id = $1 and reading_year = 2026 and reading_month = 5`,
            [well4SourceId],
          ),
        ),
      /locked/i,
    );
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update nwrb_monthly_readings set verified_by = $2, verified_at = now()
            where source_id = $1 and reading_year = 2026 and reading_month = 5`,
          [well4SourceId, mgr1Id],
        ),
      true,
    );
    const mayLocked = await readingRow(5);
    assert.equal(mayLocked.verified_by, mgr1Id, 'verifying a locked month is allowed');
    assert.equal(Number(mayLocked.consumption_m3), 3000, 'locked values are unchanged');

    // (f) The activity log still saves for a locked month; the sync skips the reading instead of failing.
    await runAs(
      subUserId,
      () =>
        db.query(
          `insert into daily_activities (
             organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample
           ) values (
             $1, $2, 'production_meter_reading', $3, 'BAR Well 1',
             '{"directConsumptionM3":4000,"readingYear":2026,"readingMonth":5}'::jsonb, false
           )`,
          [orgId, subUserId, manilaTodaySql],
        ),
      true,
    );
    assert.equal(Number((await readingRow(5)).consumption_m3), 3000, 'activity sync must not rewrite a locked month');
    await setAuthUid(db, null);
    await db.query(
      `delete from daily_activities
        where organization_id = $1 and activity_type = 'production_meter_reading'
          and details->>'readingMonth' = '5'`,
      [orgId],
    );
    await db.query(`delete from nwrb_meter_replacements where source_id = $1 and date_replaced = '2026-10-10'`, [well4SourceId]);

    // Clean up temporary 061 rows & verify idempotency
    await db.query(`delete from daily_activities where id = $1`, [meterActId]);
    await db.query(`delete from nwrb_quarterly_submissions where id = $1`, [sub061Id]);
    await db.query(`delete from nwrb_meter_replacements where id = $1`, [rep061Id]);
    await db.query(`delete from nwrb_monthly_readings where source_id = $1 and reading_year = 2026`, [well4SourceId]);
    await db.exec(sql61);

    // 27j. Migration 062: Wakeboard Plant NWRB correction (well sources only; no surfacewater source)
    const sql62 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '062_nwrb_wakeboard_well_only.sql'),
      'utf8',
    );
    await setAuthUid(db, null);
    await db.exec(sql62);

    const wakeboardPlantSrcRes = await db.query<{ id: string }>(
      `select id
         from nwrb_sources
        where organization_id = $1
          and lower(btrim(source_name)) = 'wakeboard plant'`,
      [orgId],
    );
    assert.equal(wakeboardPlantSrcRes.rows.length, 0, 'Wakeboard Plant must not be registered as an NWRB source');

    const wakeboardWellsSrcRes = await db.query<{ id: string; source_name: string; source_kind: string }>(
      `select id, source_name, source_kind
         from nwrb_sources
        where organization_id = $1
          and lower(btrim(source_name)) in ('wakeboard well 1', 'wakeboard well 2', 'pavia plant')
        order by source_name`,
      [orgId],
    );
    assert.deepEqual(
      wakeboardWellsSrcRes.rows.map((r) => [r.source_name, r.source_kind]),
      [
        ['Pavia Plant', 'surfacewater'],
        ['Wakeboard Well 1', 'groundwater'],
        ['Wakeboard Well 2', 'groundwater'],
      ],
    );

    const reseed062 = await runAs(
      mgr1Id,
      () => db.query<{ cnt: number }>(`select seed_nwrb_sources_from_locations($1) as cnt`, [orgId]),
      true,
    );
    assert.equal(reseed062.rows[0].cnt, 0);

    // `production_meter_reading` rejects `Wakeboard Plant` directly, allows `Wakeboard Well 1`
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
             values ($1, $2, 'production_meter_reading', $3, 'Wakeboard Plant', false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /Wakeboard Plant uses well sources only/i,
    );

    const wbWell1Id = wakeboardWellsSrcRes.rows.find((r) => r.source_name === 'Wakeboard Well 1')!.id;
    const wbWellActId = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (
               organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample
             ) values (
               $1, $2, 'production_meter_reading', $3, 'Wakeboard Well 1',
               '{"initialReadingM3":200,"finalReadingM3":520,"directConsumptionM3":320,"readingYear":2026,"readingMonth":8}'::jsonb,
               false
             ) returning id`,
            [orgId, subUserId, manilaTodaySql],
          )
        ).rows[0].id,
      true,
    );

    await setAuthUid(db, null);
    const wbSynced = (
      await db.query<{ consumption_m3: string | null; data_source: string }>(
        `select consumption_m3::text, data_source
           from nwrb_monthly_readings
          where source_id = $1 and reading_year = 2026 and reading_month = 8`,
        [wbWell1Id],
      )
    ).rows[0];
    assert.equal(Number(wbSynced.consumption_m3), 320);
    assert.equal(wbSynced.data_source, 'activity_log');

    await db.query(`delete from daily_activities where id = $1`, [wbWellActId]);
    await db.query(`delete from nwrb_monthly_readings where source_id = $1 and reading_year = 2026`, [wbWell1Id]);
    await db.exec(sql62);

    // 27k. Migration 064: NWRB permittee profiles (well groups)
    const profA = (
      await runAs(mgr1Id, () =>
        db.query<{ id: string }>(
          `insert into nwrb_permittee_profiles (organization_id, profile_name, permittee_name, mailing_address)
           values ($1, 'Wakeboard wells', 'Wakeboard Water Co.', 'Wakeboard Rd.') returning id`,
          [orgId],
        ),
        true,
      )
    ).rows[0].id;
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(
            `insert into nwrb_permittee_profiles (organization_id, profile_name) values ($1, '  WAKEBOARD wells ')`,
            [orgId],
          ),
        ),
      /duplicate|unique/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(`insert into nwrb_permittee_profiles (organization_id, profile_name) values ($1, 'Rogue')`, [orgId]),
        ),
      /42501|row-level security/i,
    );
    const profSrcId = (
      await db.query<{ id: string }>(
        `insert into nwrb_sources (organization_id, source_name, source_kind) values ($1, 'Profile Test Well', 'groundwater') returning id`,
        [orgId],
      )
    ).rows[0].id;
    await runAs(mgr1Id, () =>
      db.query(`update nwrb_sources set permittee_profile_id = $2 where id = $1`, [profSrcId, profA]),
      true,
    );
    // another organization's profile cannot be attached
    const profOrgId = (
      await db.query<{ id: string }>(`insert into organizations (name) values ('Profile Foreign Org') returning id`)
    ).rows[0].id;
    const foreignProf = (
      await db.query<{ id: string }>(
        `insert into nwrb_permittee_profiles (organization_id, profile_name) values ($1, 'Foreign') returning id`,
        [profOrgId],
      )
    ).rows[0].id;
    await assert.rejects(
      () =>
        db.query(`update nwrb_sources set permittee_profile_id = $2 where id = $1`, [profSrcId, foreignProf]),
      /does not belong to this organization/i,
    );
    // deleting a profile returns its sources to the default profile (NULL)
    await runAs(mgr1Id, () => db.query(`delete from nwrb_permittee_profiles where id = $1`, [profA]), true);
    const afterDel = await db.query<{ permittee_profile_id: string | null }>(
      `select permittee_profile_id from nwrb_sources where id = $1`,
      [profSrcId],
    );
    assert.equal(afterDel.rows[0].permittee_profile_id, null);
    await db.query(`delete from nwrb_sources where id = $1`, [profSrcId]);
    await db.query(`delete from nwrb_permittee_profiles where id = $1`, [foreignProf]);
    await db.query(`delete from organizations where id = $1`, [profOrgId]);

    // 27l. Migration 065: Desludging site validation and two-way PMS task auto-sync
    const sql65 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '065_desludging_activity_and_pm_sync.sql'),
      'utf8',
    );
    await setAuthUid(db, null);
    await db.exec(sql65);

    const subOpLookup = await db.query<{ operator_id: string | null }>(
      `select operator_id from user_profiles where id = $1`,
      [subUserId],
    );
    const subOpId065 = subOpLookup.rows[0]?.operator_id;
    assert.ok(subOpId065, 'subUserId must have an operator_id for PM sync verification');

    // Site validation rejects desludging outside Pavia Plant / Floc Tanks / Clarifiers
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
             values ($1, $2, 'desludging', $3, 'BAR Well 1', false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        ),
      /Desludging can only be logged at Pavia Plant/i,
    );

    // Seed 4 open PMS desludging tasks scheduled today for verification
    await setAuthUid(db, null);
    const pmFloc1Id = (
      await db.query<{ id: string }>(
        `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
         values ($1, 'DESLUDG', 'Desludging of Floc Tank 1', array['Pavia Plant Floc Tank 1'], $2, 'planned', array[$3::uuid])
         returning id`,
        [orgId, manilaTodaySql, subOpId065],
      )
    ).rows[0].id;
    const pmClarAnyId = (
      await db.query<{ id: string }>(
        `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
         values ($1, 'TANK', 'Clarifier Desludging', array['Pavia Plant'], $2, 'planned', array[$3::uuid])
         returning id`,
        [orgId, manilaTodaySql, subOpId065],
      )
    ).rows[0].id;
    const pmFloc2Id = (
      await db.query<{ id: string }>(
        `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
         values ($1, 'DESLUDG', 'Desludging of Floc Tank 2', array['Pavia Plant Floc Tank 2'], $2, 'planned', array[$3::uuid])
         returning id`,
        [orgId, manilaTodaySql, subOpId065],
      )
    ).rows[0].id;
    const pmFlocAllId = (
      await db.query<{ id: string }>(
        `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
         values ($1, 'DESLUDG', 'Desludging of Floc Tank 1, 2 and 3', array['Pavia Plant'], $2, 'planned', array[$3::uuid])
         returning id`,
        [orgId, manilaTodaySql, subOpId065],
      )
    ).rows[0].id;

    // Operator logs Desludging for Floc Tank 1 + Clarifier 1 -> closes Floc Tank 1 & Clarifier Desludging only
    const disludgeAct1Id = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (
               organization_id, logged_by, lead_operator_id, activity_type, activity_date, site_or_well, details, notes, is_sample
             ) values (
               $1, $2, $3, 'desludging', $4, 'Pavia Plant',
               '{"units":["Pavia Plant Floc Tank 1","Pavia Plant Clarifier 1"],"runsCount":2,"dischargeClarity":"Turbid"}'::jsonb,
               'Morning desludge',
               false
             ) returning id`,
            [orgId, subUserId, subOpId065, manilaTodaySql],
          )
        ).rows[0].id,
      true,
    );

    await setAuthUid(db, null);
    const pmAfterFirst = await db.query<{ id: string; status: string; completed_by_operator_ids: string[] }>(
      `select id, status, completed_by_operator_ids
         from pm_tasks
        where id in ($1, $2, $3, $4)`,
      [pmFloc1Id, pmClarAnyId, pmFloc2Id, pmFlocAllId],
    );
    const pmStatusById = new Map(pmAfterFirst.rows.map((r) => [r.id, r]));
    assert.equal(pmStatusById.get(pmFloc1Id)?.status, 'done');
    assert.equal(pmStatusById.get(pmClarAnyId)?.status, 'done');
    assert.deepEqual(pmStatusById.get(pmFloc1Id)?.completed_by_operator_ids, [subOpId065]);
    assert.equal(pmStatusById.get(pmFloc2Id)?.status, 'planned');
    assert.equal(pmStatusById.get(pmFlocAllId)?.status, 'planned');

    // Operator logs Floc Tanks 2 & 3 -> completes cumulative Floc Tank 1, 2 and 3 task + Floc Tank 2 task
    const disludgeAct2Id = await runAs(
      subUserId,
      async () =>
        (
          await db.query<{ id: string }>(
            `insert into daily_activities (
               organization_id, logged_by, lead_operator_id, activity_type, activity_date, site_or_well, details, is_sample
             ) values (
               $1, $2, $3, 'desludging', $4, 'Pavia Plant',
               '{"units":["Pavia Plant Floc Tank 2","Pavia Plant Floc Tank 3"],"runsCount":1}'::jsonb,
               false
             ) returning id`,
            [orgId, subUserId, subOpId065, manilaTodaySql],
          )
        ).rows[0].id,
      true,
    );

    await setAuthUid(db, null);
    const pmAfterSecond = await db.query<{ id: string; status: string }>(
      `select id, status from pm_tasks where id in ($1, $2)`,
      [pmFloc2Id, pmFlocAllId],
    );
    for (const row of pmAfterSecond.rows) {
      assert.equal(row.status, 'done');
    }

    await db.query(`delete from daily_activities where id in ($1, $2)`, [disludgeAct1Id, disludgeAct2Id]);
    await db.query(`delete from pm_tasks where id in ($1, $2, $3, $4)`, [pmFloc1Id, pmClarAnyId, pmFloc2Id, pmFlocAllId]);
    await db.exec(sql65);

    // 28. End-state catalog audit: RLS, policies, and SECURITY DEFINER search_path
    const definerFns = await db.query<{ name: string; proconfig: string[] | null }>(
      `select p.proname::text as name, p.proconfig
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef = true
       order by p.proname`,
    );
    assert.ok(definerFns.rows.length > 0, 'Expected SECURITY DEFINER functions in public schema');
    for (const fn of definerFns.rows) {
      const hasPinnedSearchPath = (fn.proconfig ?? []).some((cfg) => /^search_path=/i.test(cfg));
      assert.ok(
        hasPinnedSearchPath,
        `SECURITY DEFINER function public.${fn.name} must pin SET search_path`,
      );
    }

    const publicTables = await db.query<{ tablename: string; rls_enabled: boolean }>(
      `select c.relname::text as tablename, c.relrowsecurity as rls_enabled
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p')
       order by c.relname`,
    );
    assert.ok(publicTables.rows.length > 0, 'Expected tables in public schema');
    for (const tbl of publicTables.rows) {
      assert.equal(tbl.rls_enabled, true, `Table public.${tbl.tablename} must have RLS enabled`);
    }

    const allPolicies = await db.query<{
      tablename: string;
      policyname: string;
      permissive: string;
      cmd: string;
      qual: string | null;
      with_check: string | null;
    }>(
      `select tablename::text, policyname::text, permissive::text, cmd::text, qual::text, with_check::text
       from pg_policies
       where schemaname = 'public'
       order by tablename, policyname`,
    );

    const SERVICE_ROLE_ONLY_TABLES = new Set([
      'route_compute_cache',
      'route_compute_rate_hits',
      'sample_photo_cleanup',
    ]);
    const policiesByTable = new Map<string, typeof allPolicies.rows>();
    for (const pol of allPolicies.rows) {
      const list = policiesByTable.get(pol.tablename) ?? [];
      list.push(pol);
      policiesByTable.set(pol.tablename, list);

      if (pol.permissive === 'PERMISSIVE') {
        assert.notEqual(
          (pol.qual ?? '').trim().toLowerCase(),
          'true',
          `Policy ${pol.policyname} on ${pol.tablename} must not use unguarded USING (true)`,
        );
        assert.notEqual(
          (pol.with_check ?? '').trim().toLowerCase(),
          'true',
          `Policy ${pol.policyname} on ${pol.tablename} must not use unguarded WITH CHECK (true)`,
        );
      }
    }

    // 66: admin-only setup_health() probe reports every probed object as present after all migrations run,
    // and is not callable by non-admins.
    const health66 = await runAs(adminId, async () => {
      const r = await db.query<{ h: { checks: Array<{ migration: number; object: string; ok: boolean }> } }>(
        `select setup_health() as h`,
      );
      return r.rows[0].h;
    });
    assert.ok(health66.checks.length >= 10, 'setup_health() should probe objects from several migrations');
    assert.deepEqual(
      // 067/068/071 objects are redefined by older migrations (042/045/049/059) this test re-runs earlier; all are re-applied and checked at 69g/71e.
      // The 076 incident photo policy is likewise overwritten by older storage-policy migrations this test re-runs; re-applied and checked at 69g.
      health66.checks.filter(
        (c) => !c.ok && c.migration !== 67 && c.migration !== 68 && c.migration !== 71 && c.object !== 'activity-media incident photo upload policy',
      ),
      [],
      'every setup_health() probe must pass once all migrations are applied (fix the probe name if an object was renamed)',
    );
    await assert.rejects(() => runAs(mgr1Id, () => db.query(`select setup_health()`)), /Only admins/i);

    // 67: operators read only unassigned / own-assigned / self-created job orders (013 intent, lost in 034/042)
    const sql67 = fs.readFileSync(path.join(MIGRATIONS_DIR, '067_restore_job_order_read_scope.sql'), 'utf8');
    await db.exec(sql67); // idempotent re-run
    await setAuthUid(db, null);
    await db.query(
      `insert into job_orders (organization_id, jo_number, title, assigned_operator_ids, created_by)
       values ($1, 'AUTO', 'JO067 unassigned', '{}'::uuid[], $2),
              ($1, 'AUTO', 'JO067 mine', array[$3]::uuid[], $2),
              ($1, 'AUTO', 'JO067 other operator', array[$4]::uuid[], $2)`,
      [orgId, adminId, opId, subOpId],
    );
    const visibleJo067 = async (uid: string) =>
      runAs(uid, async () => {
        const r = await db.query<{ title: string }>(
          `select title from job_orders where title like 'JO067 %' order by title`,
        );
        return r.rows.map((x) => x.title);
      });
    assert.deepEqual(
      await visibleJo067(assignedUserId),
      ['JO067 mine', 'JO067 unassigned'],
      'linked operator sees unassigned and own-assigned job orders only',
    );
    assert.deepEqual(
      await visibleJo067(unlinkedOpUserId),
      ['JO067 unassigned'],
      'operator without a linked operator record sees unassigned job orders only',
    );
    assert.deepEqual(
      await visibleJo067(adminId),
      ['JO067 mine', 'JO067 other operator', 'JO067 unassigned'],
      'admin still reads every job order',
    );

    // 68: Polymer can be logged in grams. 500 g deducts 0.5 kg (not 500 kg); sacks and kg still work.
    // Earlier steps re-run 045/049, which redefine sync_consumable_chemical_dosing(), so apply 068 explicitly.
    const sql68 = fs.readFileSync(path.join(MIGRATIONS_DIR, '068_polymer_grams_unit.sql'), 'utf8');
    await db.exec(sql68);
    await db.exec(sql68); // idempotent re-run
    const polymerKgFor = async (details: Record<string, unknown>) =>
      runAs(subUserId, async () => {
        const res = await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chemical_dosing', '2026-12-03', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [orgId, subUserId, JSON.stringify(details)],
        );
        const id = res.rows[0].id;
        const movs = await db.query<{ quantity_delta: string }>(
          `select cm.quantity_delta::text
           from consumable_movements cm
           join consumable_items ci on ci.id = cm.item_id
           where cm.activity_id = $1 and ci.code = 'POLYMER_CATIONIC'`,
          [id],
        );
        await db.query(`delete from daily_activities where id = $1`, [id]);
        return movs.rows.map((r) => Number(r.quantity_delta));
      });
    assert.deepEqual(await polymerKgFor({ polymerAmount: 500, polymerUnit: 'g' }), [-0.5]);
    assert.deepEqual(await polymerKgFor({ polymerAmount: 1, polymerUnit: 'g' }), [-0.001]);
    assert.deepEqual(await polymerKgFor({ polymerAmount: 2500, polymerUnit: 'Grams' }), [-2.5]);
    assert.deepEqual(await polymerKgFor({ polymerAmount: 10, polymerUnit: 'kg' }), [-10]);
    assert.deepEqual(await polymerKgFor({ polymerAmount: 2, polymerUnit: 'sacks' }), [-50]);
    // Legacy rows with no unit are still read as kg.
    assert.deepEqual(await polymerKgFor({ polymerAmount: 7 }), [-7]);

    // An unrecognised polymer unit is rejected instead of silently being read as kg.
    await assert.rejects(
      () => polymerKgFor({ polymerAmount: 500, polymerUnit: 'mg' }),
      /Unsupported polymer unit/i,
    );
    // A dose under 1 g would round to a zero movement, so it is rejected.
    await assert.rejects(
      () => polymerKgFor({ polymerAmount: 0.4, polymerUnit: 'g' }),
      /at least 1 g/i,
    );

    // 69: Strict Chlorine DPD Reagent gate on chlorine residual readings + auto-deduction of CHLORINE_REAGENT
    // Earlier steps re-run 049 (redefining sync_consumable_inventory_from_activity), so apply 069 explicitly.
    const sql69 = fs.readFileSync(path.join(MIGRATIONS_DIR, '069_chlorine_reagent_quality_checks.sql'), 'utf8');
    await db.exec(sql69);
    await db.exec(sql69); // idempotent re-run

    // 69a: Reject chlorine residual readings when chlorineReagentSachets is missing or 0 across all 4 types
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'water_sampling', '2026-12-03', 'Pavia Plant', '{"chlorineResidual":"0.6"}'::jsonb, false)`,
            [orgId, subUserId],
          ),
        ),
      /at least 1 pc/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'pump_monitoring', '2026-12-03', 'Pavia Plant', '{"chlorineResidual":"0.5","chlorineReagentSachets":0}'::jsonb, false)`,
            [orgId, subUserId],
          ),
        ),
      /at least 1 pc/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'chlorine_refill', '2026-12-03', 'Pavia Plant', '{"chemicalType":"Calcium Hypochlorite 70% (granules)","amountAdded":2,"amountUnit":"kg","chlorineResidual":"0.7"}'::jsonb, false)`,
            [orgId, subUserId],
          ),
        ),
      /at least 1 pc/i,
    );
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'tank_cleaning', '2026-12-03', 'Pavia Plant Clarifier 1', '{"tankCleaning":{"chlorinePost":"0.4"}}'::jsonb, false)`,
            [orgId, subUserId],
          ),
        ),
      /at least 1 pc/i,
    );

    // 69b: water_sampling with reagents >= 1 succeeds and auto-deducts CHLORINE_REAGENT at Pavia Plant
    const ws69 = await runAs(subUserId, async () => {
      const ins = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'water_sampling', '2026-12-03', 'Pavia Plant', '{"chlorineReagentSachets":2,"chlorineResidual":"0.65","turbidityNtu":"0.3"}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      const id = ins.rows[0].id;
      const mov = await db.query<{ quantity_delta: string; site_name: string }>(
        `select cm.quantity_delta::text, cm.site_name
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
         where cm.activity_id = $1 and ci.code = 'CHLORINE_REAGENT'`,
        [id],
      );
      return { id, movs: mov.rows };
    }, true);
    assert.deepEqual(
      ws69.movs.map((m) => ({ qty: Number(m.quantity_delta), site: m.site_name })),
      [{ qty: -2, site: 'Pavia Plant' }],
    );

    // Updating a row to clear chlorineReagentSachets to 0 while keeping chlorineResidual is rejected
    await assert.rejects(
      () =>
        runAs(subUserId, () =>
          db.query(
            `update daily_activities
             set details = '{"chlorineReagentSachets":0,"chlorineResidual":"0.65"}'::jsonb
             where id = $1`,
            [ws69.id],
          ),
        ),
      /at least 1 pc/i,
    );
    await runAs(subUserId, () => db.query(`delete from daily_activities where id = $1`, [ws69.id]), true);

    // 69c: chlorine_refill with both dose AND DPD reagent deducts BOTH CHLORINE_GRAN and CHLORINE_REAGENT (and rolls up child site to parent plant)
    const cr69 = await runAs(subUserId, async () => {
      const ins = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'chlorine_refill', '2026-12-03', 'Pavia Plant Product Tank 1', '{"chemicalType":"Calcium Hypochlorite 70% (granules)","amountAdded":3,"amountUnit":"kg","chlorineReagentSachets":1,"chlorineResidual":"0.8"}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      const id = ins.rows[0].id;
      const mov = await db.query<{ code: string; quantity_delta: string; site_name: string }>(
        `select ci.code, cm.quantity_delta::text, cm.site_name
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
         where cm.activity_id = $1
         order by ci.code`,
        [id],
      );
      await db.query(`delete from daily_activities where id = $1`, [id]);
      return mov.rows;
    });
    assert.deepEqual(
      cr69.map((m) => ({ code: m.code, qty: Number(m.quantity_delta), site: m.site_name })),
      [
        { code: 'CHLORINE_GRAN', qty: -3, site: 'Pavia Plant' },
        { code: 'CHLORINE_REAGENT', qty: -1, site: 'Pavia Plant' },
      ],
    );

    // 69d: tank_cleaning target disinfection ppm alone stays allowed (no reagents required), while pre/post + reagents deducts stock at parent plant
    const tc69 = await runAs(subUserId, async () => {
      const targetOnly = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'tank_cleaning', '2026-12-03', 'Pavia Plant Clarifier 1', '{"tankCleaning":{"chlorineDisinfection":"50"}}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      await db.query(`delete from daily_activities where id = $1`, [targetOnly.rows[0].id]);

      const withReagent = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'tank_cleaning', '2026-12-03', 'Pavia Plant Clarifier 1', '{"chlorineReagentSachets":3,"tankCleaning":{"chlorineReagentSachets":"3","chlorinePre":"0.3","chlorinePost":"0.6"}}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      );
      const id = withReagent.rows[0].id;
      const mov = await db.query<{ quantity_delta: string; site_name: string }>(
        `select cm.quantity_delta::text, cm.site_name
         from consumable_movements cm
         join consumable_items ci on ci.id = cm.item_id
         where cm.activity_id = $1 and ci.code = 'CHLORINE_REAGENT'`,
        [id],
      );
      await db.query(`delete from daily_activities where id = $1`, [id]);
      return mov.rows;
    });
    assert.deepEqual(
      tc69.map((m) => ({ qty: Number(m.quantity_delta), site: m.site_name })),
      [{ qty: -3, site: 'Pavia Plant' }],
    );

    // 69e: Sample log still enforces the reagent gate, yet skips consumable_movements deduction
    await assert.rejects(
      () =>
        runAs(mgr1Id, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'water_sampling', '2026-12-03', 'Pavia Plant', '{"chlorineResidual":"0.5"}'::jsonb, true)`,
            [orgId, mgr1Id],
          ),
        ),
      /at least 1 pc/i,
    );
    const sampleMovCount69 = await runAs(mgr1Id, async () => {
      const ins = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'water_sampling', '2026-12-03', 'Pavia Plant', '{"chlorineReagentSachets":2,"chlorineResidual":"0.5"}'::jsonb, true)
         returning id`,
        [orgId, mgr1Id],
      );
      const id = ins.rows[0].id;
      const cnt = await db.query<{ c: string }>(
        `select count(*)::text as c from consumable_movements where activity_id = $1`,
        [id],
      );
      await db.query(`delete from daily_activities where id = $1`, [id]);
      return Number(cnt.rows[0].c);
    });
    assert.equal(sampleMovCount69, 0, 'sample water_sampling logs must not deduct CHLORINE_REAGENT stock');

    // 69f: Legacy pre-069 row with chlorineResidual and no chlorineReagentSachets can still be verified by a supervisor
    await setAuthUid(db, null);
    await db.exec(`alter table daily_activities disable trigger trg_daily_activities_chlorine_reagent_gate`);
    const legacyRow = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'water_sampling', '2026-12-03', 'Pavia Plant', '{"chlorineResidual":"0.5"}'::jsonb, false)
       returning id`,
      [orgId, subUserId],
    );
    await db.exec(`alter table daily_activities enable trigger trg_daily_activities_chlorine_reagent_gate`);
    await runAs(mgr1Id, async () => {
      const upd = await db.query<{ status: string }>(
        `update daily_activities set status = 'verified' where id = $1 returning status`,
        [legacyRow.rows[0].id],
      );
      assert.equal(upd.rows[0].status, 'verified');
    });
    await setAuthUid(db, null);
    await db.query(`delete from daily_activities where id = $1`, [legacyRow.rows[0].id]);

    // 70: skipped reagent deductions warn instead of failing the log; the function stays idempotent
    const sql70 = fs.readFileSync(path.join(MIGRATIONS_DIR, '070_reagent_deduction_warning_and_health_probes.sql'), 'utf8');
    await db.exec(sql70);
    await db.exec(sql70);
    const noSiteLog = await runAs(subUserId, () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'water_sampling', '2026-12-03', 'Nowhere Unknown Site', '{"chlorineResidual":"0.6","chlorineReagentSachets":2}'::jsonb, false)
         returning id`,
        [orgId, subUserId],
      ),
    );
    assert.equal(noSiteLog.rows.length, 1, 'a log at an unresolvable site is still saved');
    const noSiteMoves = await db.query(`select 1 from consumable_movements where activity_id = $1`, [noSiteLog.rows[0].id]);
    assert.equal(noSiteMoves.rows.length, 0, 'no stock moves when the site cannot be resolved');
    await db.query(`delete from daily_activities where id = $1`, [noSiteLog.rows[0].id]);

    // 71: integrity & security hardening (job order completed_at guard, admin self-verify block, viewer phone restriction, GPS bounds)
    const sql71 = fs.readFileSync(path.join(MIGRATIONS_DIR, '071_integrity_security_hardening.sql'), 'utf8');
    await db.exec(sql71);
    await db.exec(sql71);

    // 71a: job_orders rejects completed_at before created_at or in the future, while allowing genuine offline completion after creation
    const jo71Res = await runAs(
      adminId,
      () =>
        db.query<{ id: string; created_at: string }>(
          `insert into job_orders (organization_id, jo_number, title, priority, status, created_by, assigned_operator_ids, is_sample)
           values ($1, 'JO-071-TEST', 'Backdate guard test', 'high', 'pending', $2, array[$3]::uuid[], false)
           returning id, created_at`,
          [orgId, adminId, opId],
        ),
      true,
    );
    const jo71Id = jo71Res.rows[0].id;
    // Set created_at back 2 days via superuser so we can test genuine offline completion between created_at and now()
    await setAuthUid(db, null);
    await db.query(`update job_orders set created_at = now() - interval '2 days' where id = $1`, [jo71Id]);

    await assert.rejects(
      runAs(adminId, () =>
        db.query(
          `update job_orders set status = 'completed', completed_at = now() - interval '30 days' where id = $1`,
          [jo71Id],
        ),
      ),
      /cannot be earlier than creation time/i,
      'backdating job order completed_at a month before creation must fail',
    );
    await assert.rejects(
      runAs(adminId, () =>
        db.query(
          `update job_orders set status = 'completed', completed_at = now() + interval '1 hour' where id = $1`,
          [jo71Id],
        ),
      ),
      /cannot be in the future/i,
      'future job order completed_at must fail',
    );
    // Genuine offline completion recorded 1 day ago (between created_at 2d ago and now) succeeds
    await runAs(
      adminId,
      () =>
        db.query(
          `update job_orders set status = 'completed', completed_at = now() - interval '1 day' where id = $1`,
          [jo71Id],
        ),
      true,
    );
    await setAuthUid(db, null);
    const jo71After = await db.query<{ status: string; completed_at: string }>(`select status, completed_at from job_orders where id = $1`, [jo71Id]);
    assert.equal(jo71After.rows[0].status, 'completed');
    assert.ok(jo71After.rows[0].completed_at);
    await db.query(`delete from job_orders where id = $1`, [jo71Id]);

    // 71b: admin cannot verify their own activity log (on insert or update), nor reassign logged_by, while verifying another user's log works
    await assert.rejects(
      runAs(adminId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, status, is_sample)
           values ($1, $2, 'pump_monitoring', '2026-12-03', 'verified', false)`,
          [orgId, adminId],
        ),
      ),
      /cannot verify your own activity log/i,
      'admin inserting an already-verified own log must fail',
    );
    const adminOwnLog = await runAs(
      adminId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, status, is_sample)
           values ($1, $2, 'pump_monitoring', '2026-12-03', 'submitted', false)
           returning id`,
          [orgId, adminId],
        ),
      true,
    );
    const adminOwnLogId = adminOwnLog.rows[0].id;
    await assert.rejects(
      runAs(adminId, () =>
        db.query(
          `update daily_activities set status = 'verified', verified_by = $1, verified_at = now() where id = $2`,
          [adminId, adminOwnLogId],
        ),
      ),
      /cannot verify your own activity log/i,
      'admin verifying their own activity log must fail',
    );
    await assert.rejects(
      runAs(adminId, () =>
        db.query(
          `update daily_activities set logged_by = $1, status = 'verified', verified_by = $2, verified_at = now() where id = $3`,
          [subUserId, adminId, adminOwnLogId],
        ),
      ),
      /Activity log creator cannot be reassigned/i,
      'admin reassigning logged_by to self-verify must fail',
    );
    const otherUserLog = await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, status, is_sample)
           values ($1, $2, 'pump_monitoring', '2026-12-03', 'submitted', false)
           returning id`,
          [orgId, subUserId],
        ),
      true,
    );
    await runAs(
      adminId,
      () =>
        db.query(
          `update daily_activities set status = 'verified', verified_by = $1, verified_at = now() where id = $2`,
          [adminId, otherUserLog.rows[0].id],
        ),
      true,
    );
    await setAuthUid(db, null);
    await db.query(`delete from daily_activities where id in ($1, $2)`, [adminOwnLogId, otherUserLog.rows[0].id]);

    // 71c: active viewer cannot read staff phone_number directly OR via list_staff_phone_numbers(); operational roles can via RPC
    await db.query(`update operators set phone_number = '09170001111' where id = $1`, [opId]);
    await db.query(`update user_profiles set phone_number = '09180002222' where id = $1`, [adminId]);
    await assert.rejects(
      runAs(viewerUserId, () => db.query(`select phone_number from operators limit 1`)),
      /permission denied/i,
      'active viewer must be denied direct SELECT on operators.phone_number',
    );
    await assert.rejects(
      runAs(viewerUserId, () => db.query(`select phone_number from user_profiles limit 1`)),
      /permission denied/i,
      'active viewer must be denied direct SELECT on user_profiles.phone_number',
    );
    const viewerRpcPhones = await runAs(viewerUserId, () => db.query(`select * from list_staff_phone_numbers()`));
    assert.equal(viewerRpcPhones.rows.length, 0, 'list_staff_phone_numbers() must return 0 rows for active viewer');
    // Viewer can still read non-phone directory columns
    const viewerSafeOps = await runAs(viewerUserId, () => db.query(`select id, full_name from operators where id = $1`, [opId]));
    assert.equal(viewerSafeOps.rows.length, 1, 'viewer can still read non-phone operator directory fields');
    // Active operator & admin can read staff phone numbers via RPC
    const opRpcPhones = await runAs(subUserId, () =>
      db.query<{ entity_type: string; entity_id: string; phone_number: string }>(`select * from list_staff_phone_numbers()`),
    );
    assert.ok(
      opRpcPhones.rows.some((r) => r.entity_type === 'operator' && r.entity_id === opId && r.phone_number === '09170001111'),
      'operator should read org operator phone via list_staff_phone_numbers()',
    );
    assert.ok(
      opRpcPhones.rows.some((r) => r.entity_type === 'user_profile' && r.entity_id === adminId && r.phone_number === '09180002222'),
      'operator should read org profile phone via list_staff_phone_numbers()',
    );
    // Admin can still update operators.phone_number while returning non-phone columns
    await runAs(
      adminId,
      () => db.query(`update operators set phone_number = '09179998888' where id = $1 returning id, full_name`, [opId]),
      true,
    );

    // 71d: daily_activities rejects impossible GPS coordinates (lat 999, lng 200, (0,0), half-pairs) and accepts valid Iloilo coordinates
    for (const [lat, lng, desc] of [
      [999, 122.54, 'lat 999'],
      [-91, 122.54, 'lat -91'],
      [10.77, 200, 'lng 200'],
      [0, 0, 'null island (0, 0)'],
      [10.77, null, 'half-pair missing lng'],
      [null, 122.54, 'half-pair missing lat'],
    ] as Array<[number | null, number | null, string]>) {
      await assert.rejects(
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, gps_lat, gps_lng, is_sample)
             values ($1, $2, 'pump_monitoring', '2026-12-03', $3, $4, false)`,
            [orgId, subUserId, lat, lng],
          ),
        ),
        /check constraint/i,
        `daily_activities must reject impossible GPS: ${desc}`,
      );
    }
    const validGpsLog = await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, gps_lat, gps_lng, is_sample)
           values ($1, $2, 'pump_monitoring', '2026-12-03', 10.775, 122.541, false)
           returning id`,
          [orgId, subUserId],
        ),
      true,
    );
    assert.equal(validGpsLog.rows.length, 1);
    await setAuthUid(db, null);
    await db.query(`delete from daily_activities where id = $1`, [validGpsLog.rows[0].id]);

    // Re-apply 067/068/072/073/074/075/076 (older migrations re-run earlier in this test redefine those objects) so their probes can pass.
    for (const f of [
      '067_restore_job_order_read_scope.sql',
      '068_polymer_grams_unit.sql',
      '072_org_chart_atomic_rpcs_and_definer_hardening.sql',
      '073_setup_health_caller_check.sql',
      '074_pavia_meter_remarks_and_repair.sql',
      '075_pavia_meter_remark_resolution_fixes.sql',
      '076_incident_reports.sql',
      '077_incident_review_guard_and_policy_probe.sql',
    ]) {
      await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'));
    }

    // 69g + 71e + 72 + 74 + 76: setup_health() includes migration 69..76 probes and all pass
    const health69 = await runAs(adminId, async () => {
      const r = await db.query<{ h: { checks: Array<{ migration: number; object: string; ok: boolean }> } }>(
        `select setup_health() as h`,
      );
      return r.rows[0].h;
    });
    const m69Checks = health69.checks.filter((c) => c.migration === 69);
    assert.equal(m69Checks.length, 2, 'setup_health() should report both migration 069 probes');
    const m71Checks = health69.checks.filter((c) => c.migration === 71);
    assert.equal(m71Checks.length, 4, 'setup_health() should report all 4 migration 071 probes');
    const m72Checks = health69.checks.filter((c) => c.migration === 72);
    assert.equal(m72Checks.length, 3, 'setup_health() should report all 3 migration 072 probes');
    const m74Checks = health69.checks.filter((c) => c.migration === 74);
    assert.equal(m74Checks.length, 3, 'setup_health() should report all 3 migration 074 probes');
    const m76Checks = health69.checks.filter((c) => c.migration === 76);
    assert.equal(m76Checks.length, 4, 'setup_health() should report all 4 migration 076 probes');
    assert.deepEqual(
      health69.checks.filter((c) => !c.ok),
      [],
      'every setup_health() probe must pass after migration 076',
    );
    assert.deepEqual(
      health69.checks.filter((c) => c.migration >= 67 && c.migration !== 69).map((c) => c.migration),
      [67, 68, 70, 71, 71, 71, 71, 72, 72, 72, 73, 74, 74, 74, 75, 76, 76, 76, 76, 77],
      'setup_health() should probe migrations 067, 068, 070, 071, 072, 073, 074, 075, 076 and 077',
    );

    // 73: the guard itself rejects non-admin API roles (independently of the EXECUTE grant)
    const setRole = (role: string) => db.query(`select set_config('request.jwt.claim.role', $1, false)`, [role]);
    await setAuthUid(db, null);
    for (const role of ['anon', 'authenticated']) {
      await setRole(role);
      await assert.rejects(db.query(`select setup_health()`), /Only admins can view setup health/);
    }
    await setRole('service_role');
    await db.query(`select setup_health()`);
    await setRole('');
    await db.query(`select setup_health()`); // direct database session, no API JWT

    // 72a: Zero non-trigger SECURITY DEFINER functions grant EXECUTE to anon
    const anonDefinerFuncs = await db.query<{ proname: string }>(
      `select p.proname
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.prosecdef
          and p.prorettype <> 'trigger'::regtype
          and has_function_privilege('anon', p.oid, 'execute')
        order by p.proname`,
    );
    assert.deepEqual(
      anonDefinerFuncs.rows.map((r) => r.proname),
      [],
      'no non-trigger SECURITY DEFINER function may grant EXECUTE to anon',
    );

    // 72b: assign_user_to_position() atomically vacates old position and assigns new one, and rolls back on failure
    await setAuthUid(db, null);
    const posA = (
      await db.query<{ id: string }>(
        `insert into org_positions (organization_id, title, department_group, tier, holder_user_id, is_vacant, is_active, sort_order)
         values ($1, 'Test Head A', 'OPS', 'head', $2, false, true, 901) returning id`,
        [orgId, mgr1Id],
      )
    ).rows[0].id;
    const posB = (
      await db.query<{ id: string }>(
        `insert into org_positions (organization_id, title, department_group, tier, holder_user_id, is_vacant, is_active, sort_order)
         values ($1, 'Test Head B', 'OPS', 'head', null, true, true, 902) returning id`,
        [orgId],
      )
    ).rows[0].id;
    const posChild = (
      await db.query<{ id: string }>(
        `insert into org_positions (organization_id, title, department_group, tier, parent_position_id, holder_operator_id, is_vacant, is_active, sort_order)
         values ($1, 'Test Child Op', 'OPS', 'staff', $2, $3, false, true, 903) returning id`,
        [orgId, posA, opId],
      )
    ).rows[0].id;
    const posSecondary = (
      await db.query<{ id: string }>(
        `insert into org_positions (organization_id, title, department_group, tier, parent_position_id, secondary_parent_id, is_vacant, is_active, sort_order)
         values ($1, 'Test Dotted Lead', 'OPS', 'leadman', $2, $3, false, true, 904) returning id`,
        [orgId, posB, posA],
      )
    ).rows[0].id;

    // Failure mid-assignment (invalid target position) leaves original position untouched!
    await assert.rejects(
      runAs(adminId, () =>
        db.query(`select assign_user_to_position($1, $2)`, [mgr1Id, '00000000-0000-4000-8000-000000000099']),
      ),
      /Position not found/i,
    );
    const posAAfterBadAssign = (
      await db.query<{ holder_user_id: string | null; is_vacant: boolean }>(
        `select holder_user_id, is_vacant from org_positions where id = $1`,
        [posA],
      )
    ).rows[0];
    assert.equal(posAAfterBadAssign.holder_user_id, mgr1Id, 'failed assign_user_to_position must NOT vacate prior position');
    assert.equal(posAAfterBadAssign.is_vacant, false);

    // Non-admin cannot call assign_user_to_position or restructure_org_positions
    await assert.rejects(
      runAs(mgr1Id, () => db.query(`select assign_user_to_position($1, $2)`, [mgr1Id, posB])),
      /Only admins/i,
    );
    await assert.rejects(
      runAs(mgr1Id, () => db.query(`select restructure_org_positions($1, $2, true)`, [posA, posB])),
      /Only admins/i,
    );

    // Valid assign_user_to_position vacates posA and fills posB in one transaction
    await runAs(adminId, () => db.query(`select assign_user_to_position($1, $2)`, [mgr1Id, posB]), true);
    const [afterA, afterB] = (
      await db.query<{ id: string; holder_user_id: string | null; is_vacant: boolean }>(
        `select id, holder_user_id, is_vacant from org_positions where id in ($1, $2) order by sort_order`,
        [posA, posB],
      )
    ).rows;
    assert.equal(afterA.holder_user_id, null);
    assert.equal(afterA.is_vacant, true);
    assert.equal(afterB.holder_user_id, mgr1Id);
    assert.equal(afterB.is_vacant, false);

    // 72c: restructure_org_positions() rejects cycles (moving parent under its own child) without partial writes
    await assert.rejects(
      runAs(adminId, () => db.query(`select restructure_org_positions($1, $2, true)`, [posA, posChild])),
      /target position reports under the source/i,
    );
    const childAfterCycleReject = (
      await db.query<{ parent_position_id: string | null }>(`select parent_position_id from org_positions where id = $1`, [posChild])
    ).rows[0];
    assert.equal(childAfterCycleReject.parent_position_id, posA, 'cycle rejection must leave org chart unchanged');

    // A1: a failure after children were already re-parented (the archive step) rolls everything back
    await db.exec(`
      create function test_fail_archive() returns trigger language plpgsql as $$
      begin raise exception 'forced mid-flow failure'; end $$;
      create trigger trg_test_fail_archive before update on org_positions
        for each row when (new.is_active = false) execute function test_fail_archive();
    `);
    await assert.rejects(
      runAs(adminId, () => db.query(`select restructure_org_positions($1, $2, true)`, [posA, posB]), true),
      /forced mid-flow failure/,
    );
    const unmoved = await db.query<{ parent_position_id: string }>(
      `select parent_position_id from org_positions where id = $1`,
      [posChild],
    );
    assert.equal(unmoved.rows[0]?.parent_position_id, posA, 'mid-flow failure must leave the chart unchanged');
    await db.exec(`drop trigger trg_test_fail_archive on org_positions; drop function test_fail_archive();`);

    // Valid restructure_org_positions() atomically moves primary child, dotted child, updates operator head, and archives source
    const restructureRes = await runAs(
      adminId,
      () => db.query<{ res: { moved_count: number; secondary_moved_count: number; archived_source: boolean } }>(
        `select restructure_org_positions($1, $2, true) as res`,
        [posA, posB],
      ),
      true,
    );
    assert.equal(restructureRes.rows[0].res.moved_count, 1);
    assert.equal(restructureRes.rows[0].res.secondary_moved_count, 1);
    assert.equal(restructureRes.rows[0].res.archived_source, true);
    const postChild = (
      await db.query<{ parent_position_id: string | null }>(`select parent_position_id from org_positions where id = $1`, [posChild])
    ).rows[0];
    const postSec = (
      await db.query<{ secondary_parent_id: string | null }>(`select secondary_parent_id from org_positions where id = $1`, [posSecondary])
    ).rows[0];
    const postSrc = (
      await db.query<{ is_active: boolean; is_vacant: boolean }>(`select is_active, is_vacant from org_positions where id = $1`, [posA])
    ).rows[0];
    const postOpHead = (
      await db.query<{ department_head_id: string | null }>(`select department_head_id from operators where id = $1`, [opId])
    ).rows[0];
    assert.equal(postChild.parent_position_id, posB);
    assert.equal(postSec.secondary_parent_id, posB);
    assert.equal(postSrc.is_active, false);
    assert.equal(postSrc.is_vacant, true);
    assert.equal(postOpHead.department_head_id, mgr1Id);

    // Cleanup test org positions
    await setAuthUid(db, null);
    await db.query(`delete from org_positions where id in ($1, $2, $3, $4)`, [posChild, posSecondary, posA, posB]);

    // 72d: service_role can invoke setup_health() for scheduled cron monitoring
    await db.exec('begin; set local role service_role;');
    const svcHealth = await db.query<{ h: { checks: Array<{ ok: boolean }> } }>(`select setup_health() as h`);
    await db.exec('commit;');
    assert.ok(svcHealth.rows[0].h.checks.length > 0 && svcHealth.rows[0].h.checks.every((c) => c.ok));

    // 74a: pavia_meter_remarks RLS — only Heads (manager) and admins can insert/update/delete; operators can read only
    await assert.rejects(
      runAs(subUserId, () =>
        db.query(
          `insert into pavia_meter_remarks (organization_id, meter_key, remark_date, status, note, confirmed_by)
           values ($1, 'distribution_m3', '2026-12-08', 'stuck', 'Operator attempt', $2)`,
          [orgId, subUserId],
        ),
      ),
      /row-level security/i,
    );

    const headRemark = (
      await runAs(
        mgr1Id,
        () =>
          db.query<{ id: string; confirmed_by: string }>(
            `insert into pavia_meter_remarks (organization_id, meter_key, remark_date, status, note, confirmed_by)
             values ($1, 'distribution_m3', '2026-12-08', 'stuck', 'Confirmed stuck on site', $2)
             returning id, confirmed_by`,
            [orgId, adminId], // spoofed confirmed_by must be overwritten to auth.uid() = mgr1Id
          ),
        true,
      )
    ).rows[0];
    assert.equal(headRemark.confirmed_by, mgr1Id);

    // Operator can read the confirmed remark, but cannot update or delete it
    const opReadRemarks = await runAs(subUserId, () =>
      db.query<{ id: string }>(`select id from pavia_meter_remarks where id = $1`, [headRemark.id]),
    );
    assert.equal(opReadRemarks.rows.length, 1);
    const opUpdateRes = await runAs(subUserId, () =>
      db.query(`update pavia_meter_remarks set resolved_at = now() where id = $1`, [headRemark.id]),
    );
    assert.equal(opUpdateRes.affectedRows ?? 0, 0, 'operator must not update pavia_meter_remarks directly');

    // Partial unique index rejects a second open remark on the same meter
    await assert.rejects(
      runAs(adminId, () =>
        db.query(
          `insert into pavia_meter_remarks (organization_id, meter_key, remark_date, status, confirmed_by)
           values ($1, 'distribution_m3', '2026-12-09', 'damaged', $2)`,
          [orgId, adminId],
        ),
      ),
      /pavia_meter_remarks_org_meter_open_uidx|duplicate key/i,
    );

    // 74b: plant_meter_repair rejects non-Pavia Plant sites
    await setAuthUid(db, null);
    const nonPaviaSite = (
      await db.query<{ name: string }>(
        `select name from pm_locations where organization_id = $1 and is_active = true and lower(btrim(name)) <> 'pavia plant' limit 1`,
        [orgId],
      )
    ).rows[0]?.name;
    if (nonPaviaSite) {
      await assert.rejects(
        runAs(subUserId, () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'plant_meter_repair', '2026-12-09', $3, $4::jsonb, false)`,
            [orgId, subUserId, nonPaviaSite, JSON.stringify({ meterKey: 'distribution_m3', repairAction: 'Test' })],
          ),
        ),
        /Plant Meter Repair can only be logged at Pavia Plant/i,
      );
    }

    // 74c: Sample plant_meter_repair does NOT resolve open remark; real plant_meter_repair DOES
    const sampleRepairId = (
      await runAs(
        mgr1Id,
        () =>
          db.query<{ id: string }>(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'plant_meter_repair', '2026-12-09', 'Pavia Plant', $3::jsonb, true)
             returning id`,
            [orgId, mgr1Id, JSON.stringify({ meterKey: 'distribution_m3', repairAction: 'Sample dry run' })],
          ),
        true,
      )
    ).rows[0].id;
    await setAuthUid(db, null);
    const afterSample = (
      await db.query<{ resolved_at: string | null }>(`select resolved_at from pavia_meter_remarks where id = $1`, [headRemark.id])
    ).rows[0];
    assert.equal(afterSample.resolved_at, null, 'sample plant_meter_repair must NOT resolve an open remark');

    const realRepairId = (
      await runAs(
        subUserId,
        () =>
          db.query<{ id: string }>(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'plant_meter_repair', '2026-12-09', 'Pavia Plant', $3::jsonb, false)
             returning id`,
            [orgId, subUserId, JSON.stringify({ meterKey: 'distribution_m3', repairAction: 'Cleared jammed impeller' })],
          ),
        true,
      )
    ).rows[0].id;
    await setAuthUid(db, null);
    const afterRealRepair = (
      await db.query<{ resolved_at: string | null; resolved_via: string | null; resolved_activity_id: string | null }>(
        `select resolved_at, resolved_via, resolved_activity_id from pavia_meter_remarks where id = $1`,
        [headRemark.id],
      )
    ).rows[0];
    assert.ok(afterRealRepair.resolved_at, 'real plant_meter_repair must resolve the open remark');
    assert.equal(afterRealRepair.resolved_via, 'plant_meter_repair');
    assert.equal(afterRealRepair.resolved_activity_id, realRepairId);

    // 74d: Daily reading with meter_reset_flags[meter].replaced = true resolves open remark on that meter
    const intakeRemarkId = (
      await runAs(
        adminId,
        () =>
          db.query<{ id: string }>(
            `insert into pavia_meter_remarks (organization_id, meter_key, remark_date, status, note, confirmed_by)
             values ($1, 'intake_raw_m3', '2026-12-08', 'damaged', 'Broken ultrasonic housing', $2)
             returning id`,
            [orgId, adminId],
          ),
        true,
      )
    ).rows[0].id;
    const replacementReadingId = (
      await runAs(
        subUserId,
        () =>
          db.query<{ id: string }>(
            `insert into pavia_plant_daily_readings (
               organization_id, reading_date, power_meter_kwh, intake_raw_m3, pre_mmf_m3, distribution_m3, free_water_m3, meter_reset_flags, logged_by
             ) values ($1, '2026-12-10', 1000, 15, 5000, 4800, 200, $2::jsonb, $3)
             returning id`,
            [orgId, JSON.stringify({ intake_raw_m3: { replaced: true, prevFinalReading: 9900, newStartReading: 0 } }), subUserId],
          ),
        true,
      )
    ).rows[0].id;
    await setAuthUid(db, null);
    const afterReplacement = (
      await db.query<{ resolved_at: string | null; resolved_via: string | null; resolved_reading_id: string | null }>(
        `select resolved_at, resolved_via, resolved_reading_id from pavia_meter_remarks where id = $1`,
        [intakeRemarkId],
      )
    ).rows[0];
    assert.ok(afterReplacement.resolved_at, 'Meter replaced? reset must resolve the open remark on that meter');
    assert.equal(afterReplacement.resolved_via, 'meter_replacement');
    assert.equal(afterReplacement.resolved_reading_id, replacementReadingId);

    // 75: only a repair that returned the meter to service resolves; undoing it reopens; re-saves are no-ops
    const remark75 = async (date: string) =>
      (
        await runAs(
          adminId,
          () =>
            db.query<{ id: string }>(
              `insert into pavia_meter_remarks (organization_id, meter_key, remark_date, status, confirmed_by)
               values ($1, 'pre_mmf_m3', $2, 'stuck', $3) returning id`,
              [orgId, date, adminId],
            ),
          true,
        )
      ).rows[0].id;
    const state75 = async (id: string) => {
      await setAuthUid(db, null);
      const r = await db.query<{ open: boolean; ends: string | null }>(
        `select resolved_at is null as open, resolved_on::text as ends from pavia_meter_remarks where id = $1`,
        [id],
      );
      return r.rows[0];
    };
    const first75 = await remark75('2026-12-05');
    const repair75 = (
      await runAs(
        subUserId,
        () =>
          db.query<{ id: string }>(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details)
             values ($1, $2, 'plant_meter_repair', '2026-12-09', 'Pavia Plant', $3::jsonb) returning id`,
            [orgId, subUserId, JSON.stringify({ meterKey: 'pre_mmf_m3', returnedToService: 'No' })],
          ),
        true,
      )
    ).rows[0].id;
    assert.equal((await state75(first75)).open, true, 'a meter still out of service keeps its remark');
    const setResult75 = (value: string) =>
      db.query(`update daily_activities set details = jsonb_set(details, '{returnedToService}', to_jsonb($2::text)) where id = $1`, [
        repair75,
        value,
      ]);
    await setResult75('Yes');
    assert.deepEqual(await state75(first75), { open: false, ends: '2026-12-10' });
    await setResult75('No');
    assert.equal((await state75(first75)).open, true, 'taking the result back reopens the remark');
    await setResult75('Yes');

    // Confirming an older day than a resolved remark ends where that one began
    const older75 = await remark75('2026-12-02');
    assert.deepEqual(await state75(older75), { open: false, ends: '2026-12-05' });

    // A newer remark survives a re-save of the old repair
    const second75 = await remark75('2026-12-09');
    await db.query(`update daily_activities set notes = 'checked' where id = $1`, [repair75]);
    assert.equal((await state75(second75)).open, true);
    await db.query(`delete from daily_activities where id = $1`, [repair75]);
    assert.equal((await state75(first75)).open, false, 'a remark is not reopened while a newer one is open');

    // Same for the replacement reading: verifying it must not close a newer remark; unticking reopens
    const intake75 = (
      await db.query<{ id: string }>(
        `insert into pavia_meter_remarks (organization_id, meter_key, remark_date, status, confirmed_by)
         values ($1, 'intake_raw_m3', '2026-12-10', 'stuck', $2) returning id`,
        [orgId, adminId],
      )
    ).rows[0].id;
    await db.query(`update pavia_plant_daily_readings set free_water_m3 = 201 where id = $1`, [replacementReadingId]);
    assert.equal((await state75(intake75)).open, true);
    await db.query(`delete from pavia_meter_remarks where id = $1`, [intake75]);
    await db.query(`update pavia_plant_daily_readings set meter_reset_flags = '{}'::jsonb where id = $1`, [replacementReadingId]);
    assert.equal((await state75(intakeRemarkId)).open, true, 'unticking "Meter replaced?" reopens the remark');
    await db.query(`delete from pavia_meter_remarks where meter_key = 'pre_mmf_m3'`);

    // Cleanup 074 test records
    await db.query(`delete from pavia_meter_remarks where id in ($1, $2)`, [headRemark.id, intakeRemarkId]);
    await db.query(`delete from daily_activities where id in ($1, $2)`, [sampleRepairId, realRepairId]);
    await db.query(`delete from pavia_plant_daily_readings where id = $1`, [replacementReadingId]);

    // 76: Incident Reports (BPHRD-F-0043) — RLS isolation, server-bound signatures, reviewer freeze, immutability, notifications
    await setAuthUid(db, null);
    const opSigData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const headSigData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    await db.query(
      `insert into user_signatures (user_id, signature_data) values ($1, $2), ($3, $4)
       on conflict (user_id) do update set signature_data = excluded.signature_data`,
      [subUserId, opSigData, mgr1Id, headSigData],
    );

    // 76a: Operator creates a draft (spoofed signature & noted_by are stripped by trigger)
    const incDraft = (
      await runAs(
        subUserId,
        () =>
          db.query<{ id: string; status: string; reported_by: string; prepared_signature_data: string | null; noted_by: string | null }>(
            `insert into incident_reports (
               organization_id, status, reported_by, involved_employees, position, division_dept, immediate_superior,
               location, incident_date, incident_time, incident_details, incident_causes, immediate_action_plan,
               follow_up_recommendation, prepared_by_name, prepared_signature_data, noted_by
             ) values (
               $1, 'draft', $2, 'Substitute Op', 'Plant Operator', 'Plant Operations', 'Head One',
               'ILOILO — Pavia Plant', '2026-12-11', '08:30 AM', 'Pump tripped during peak flow.',
               'Voltage fluctuation on main feeder.', 'Switched to standby pump and logged reading.',
               'Schedule electrical check on breaker panel.', 'Substitute Op', 'data:image/png;base64,SPOOFED', $3
             ) returning id, status, reported_by, prepared_signature_data, noted_by`,
            [orgId, subUserId, mgr1Id],
          ),
        true,
      )
    ).rows[0];
    assert.equal(incDraft.status, 'draft');
    assert.equal(incDraft.reported_by, subUserId);
    assert.equal(incDraft.prepared_signature_data, null, 'draft must not carry prepared_signature_data');
    assert.equal(incDraft.noted_by, null, 'draft must strip spoofed noted_by');

    // 76b: Another operator cannot read or update this incident report; Head (manager) and Admin CAN read it
    const otherOpRead = await runAs(assignedUserId, () =>
      db.query<{ id: string }>(`select id from incident_reports where id = $1`, [incDraft.id]),
    );
    assert.equal(otherOpRead.rows.length, 0, 'other operator must not see another operator incident report');
    const headRead = await runAs(mgr1Id, () =>
      db.query<{ id: string }>(`select id from incident_reports where id = $1`, [incDraft.id]),
    );
    assert.equal(headRead.rows.length, 1, 'Department Head must see org incident reports');

    // 76c: Submitting requires non-empty details/causes/action plan and stamps server-side user_signatures
    await assert.rejects(
      runAs(subUserId, () =>
        db.query(
          `update incident_reports set status = 'submitted', incident_details = '   ' where id = $1`,
          [incDraft.id],
        ),
      ),
      /required to submit/i,
    );
    const incSubmitted = (
      await runAs(
        subUserId,
        () =>
          db.query<{ status: string; prepared_signature_data: string | null; submitted_at: string | null }>(
            `update incident_reports
               set status = 'submitted', prepared_signature_data = 'data:image/png;base64,FAKE'
             where id = $1
             returning status, prepared_signature_data, submitted_at`,
            [incDraft.id],
          ),
        true,
      )
    ).rows[0];
    assert.equal(incSubmitted.status, 'submitted');
    assert.equal(incSubmitted.prepared_signature_data, opSigData, 'trigger must stamp private user_signatures server-side');
    assert.ok(incSubmitted.submitted_at);

    // 76d: Submit triggers in-app notification to Head/Admin
    await setAuthUid(db, null);
    const submitNotifs = await db.query<{ user_id: string; kind: string }>(
      `select user_id, kind from notifications where kind = 'incident_submitted' and user_id in ($1, $2)`,
      [mgr1Id, adminId],
    );
    assert.ok(submitNotifs.rows.length >= 1, 'submitting an incident report must notify heads/admins');

    // 76e + 77: Reviewer cannot tamper with the submitted narrative or re-route the report during review
    await assertReviewerEditsRejected(db, runAs, mgr1Id, incDraft.id, subUserId);

    // 76f: Return for revision requires non-empty return_note; once returned, reporter edits & resubmits
    await assert.rejects(
      runAs(mgr1Id, () =>
        db.query(`update incident_reports set status = 'returned', return_note = '   ' where id = $1`, [incDraft.id]),
      ),
      /return note/i,
    );
    await runAs(
      mgr1Id,
      () =>
        db.query(
          `update incident_reports set status = 'returned', return_note = 'Include exact time of breaker trip.' where id = $1`,
          [incDraft.id],
        ),
      true,
    );
    await runAs(
      subUserId,
      () =>
        db.query(
          `update incident_reports
             set status = 'submitted', incident_details = 'Pump tripped at 08:28 AM during peak flow.'
           where id = $1`,
          [incDraft.id],
        ),
      true,
    );

    // 76g: Head notes the submitted report -> server-bound noted_signature_data stamped, reporter notified, row locked
    const incNoted = (
      await runAs(
        mgr1Id,
        () =>
          db.query<{ status: string; noted_by: string | null; noted_signature_data: string | null; noted_at: string | null }>(
            `update incident_reports
               set status = 'noted', noted_signature_data = 'data:image/png;base64,SPOOFED'
             where id = $1
             returning status, noted_by, noted_signature_data, noted_at`,
            [incDraft.id],
          ),
        true,
      )
    ).rows[0];
    assert.equal(incNoted.status, 'noted');
    assert.equal(incNoted.noted_by, mgr1Id);
    assert.equal(incNoted.noted_signature_data, headSigData, 'noted_signature_data must come from server user_signatures');
    assert.ok(incNoted.noted_at);

    // Noted report is permanently locked even for admin updates
    await assert.rejects(
      runAs(adminId, () =>
        db.query(`update incident_reports set location = 'TAMPERED' where id = $1`, [incDraft.id]),
      ),
      /Noted incident reports are locked/i,
    );

    // 76h: Non-admin manager cannot self-note their own incident report
    const mgrOwnInc = (
      await runAs(
        mgr1Id,
        () =>
          db.query<{ id: string }>(
            `insert into incident_reports (
               organization_id, status, reported_by, involved_employees, location, incident_date,
               incident_details, incident_causes, immediate_action_plan
             ) values (
               $1, 'submitted', $2, 'Head One', 'ILOILO', '2026-12-11',
               'Test self-filed incident.', 'Root cause.', 'Immediate action.'
             ) returning id`,
            [orgId, mgr1Id],
          ),
        true,
      )
    ).rows[0];
    await assert.rejects(
      runAs(mgr1Id, () =>
        db.query(`update incident_reports set status = 'noted' where id = $1`, [mgrOwnInc.id]),
      ),
      /cannot note your own incident report/i,
    );

    // Cleanup 076 test records
    await setAuthUid(db, null);
    await db.query(`delete from incident_reports where id in ($1, $2)`, [incDraft.id, mgrOwnInc.id]);
    await db.query(`delete from notifications where kind in ('incident_submitted', 'incident_noted', 'incident_returned')`);

    // Refresh table & policy lists so newly created 074 and 076 tables are verified by the universal RLS check below
    const publicTables076 = await db.query<{ tablename: string }>(
      `select tablename from pg_tables where schemaname = 'public' order by tablename`,
    );
    const policies076 = await db.query<{ tablename: string; policyname: string }>(
      `select tablename, policyname from pg_policies where schemaname = 'public'`,
    );
    const policiesByTable076 = new Map<string, string[]>();
    for (const p of policies076.rows) {
      policiesByTable076.set(p.tablename, [...(policiesByTable076.get(p.tablename) ?? []), p.policyname]);
    }
    assert.ok(publicTables076.rows.some((t) => t.tablename === 'pavia_meter_remarks'));
    assert.ok((policiesByTable076.get('pavia_meter_remarks') ?? []).length >= 4);
    assert.ok(publicTables076.rows.some((t) => t.tablename === 'incident_reports'));
    assert.ok((policiesByTable076.get('incident_reports') ?? []).length >= 4);

    for (const tbl of publicTables.rows) {
      const count = (policiesByTable.get(tbl.tablename) ?? []).length;
      if (SERVICE_ROLE_ONLY_TABLES.has(tbl.tablename)) {
        assert.equal(
          count,
          0,
          `Service-role-only table public.${tbl.tablename} must have 0 RLS policies`,
        );
      } else {
        assert.ok(
          count >= 1,
          `User-accessible table public.${tbl.tablename} must have at least 1 RLS policy`,
        );
      }
    }
  });
});
