import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MIGRATIONS_DIR,
  SERVICE_ROLE_ONLY_TABLES,
  assertReviewerEditsRejected,
  setAuthUid,
  type SqlIntegrationContext,
} from './context.ts';

export async function runCatalogAuditAndReagentGate(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, opId, subUserId, assignedUserId, subOpId, unlinkedOpUserId } = ctx;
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
    // 067/068/071/084/085/086/089/091 objects are redefined by older migrations (042/043/045/049/053/059/060) this test re-runs earlier; all are re-applied and checked at 69g/71e.
    // The 076 incident photo policy is likewise overwritten by older storage-policy migrations this test re-runs; re-applied and checked at 69g.
    health66.checks.filter(
      (c) => !c.ok && c.migration !== 67 && c.migration !== 68 && c.migration !== 71 && c.migration !== 85 && c.migration !== 86 && c.migration !== 89 && c.migration !== 91 && c.object !== 'activity-media incident photo upload policy' && c.object !== 'daily_activities lead operator edit policy',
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
         values ($1, $2, 'chemical_dosing', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', $3::jsonb, false)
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
           values ($1, $2, 'water_sampling', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', '{"chlorineResidual":"0.6"}'::jsonb, false)`,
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
           values ($1, $2, 'pump_monitoring', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', '{"chlorineResidual":"0.5","chlorineReagentSachets":0}'::jsonb, false)`,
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
           values ($1, $2, 'chlorine_refill', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', '{"chemicalType":"Calcium Hypochlorite 70% (granules)","amountAdded":2,"amountUnit":"kg","chlorineResidual":"0.7"}'::jsonb, false)`,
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
           values ($1, $2, 'tank_cleaning', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant Clarifier 1', '{"tankCleaning":{"chlorinePost":"0.4"}}'::jsonb, false)`,
          [orgId, subUserId],
        ),
      ),
    /at least 1 pc/i,
  );

  // 69b: water_sampling with reagents >= 1 succeeds and auto-deducts CHLORINE_REAGENT at Pavia Plant
  const ws69 = await runAs(subUserId, async () => {
    const ins = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'water_sampling', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', '{"chlorineReagentSachets":2,"chlorineResidual":"0.65","turbidityNtu":"0.3"}'::jsonb, false)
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
       values ($1, $2, 'chlorine_refill', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant Product Tank 1', '{"chemicalType":"Calcium Hypochlorite 70% (granules)","amountAdded":3,"amountUnit":"kg","chlorineReagentSachets":1,"chlorineResidual":"0.8"}'::jsonb, false)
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
       values ($1, $2, 'tank_cleaning', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant Clarifier 1', '{"tankCleaning":{"chlorineDisinfection":"50"}}'::jsonb, false)
       returning id`,
      [orgId, subUserId],
    );
    await db.query(`delete from daily_activities where id = $1`, [targetOnly.rows[0].id]);

    const withReagent = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'tank_cleaning', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant Clarifier 1', '{"chlorineReagentSachets":3,"tankCleaning":{"chlorineReagentSachets":"3","chlorinePre":"0.3","chlorinePost":"0.6"}}'::jsonb, false)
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
           values ($1, $2, 'water_sampling', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', '{"chlorineResidual":"0.5"}'::jsonb, true)`,
          [orgId, mgr1Id],
        ),
      ),
    /at least 1 pc/i,
  );
  const sampleMovCount69 = await runAs(mgr1Id, async () => {
    const ins = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'water_sampling', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', '{"chlorineReagentSachets":2,"chlorineResidual":"0.5"}'::jsonb, true)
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
     values ($1, $2, 'water_sampling', (now() at time zone 'Asia/Manila')::date, 'Pavia Plant', '{"chlorineResidual":"0.5"}'::jsonb, false)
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
       values ($1, $2, 'water_sampling', (now() at time zone 'Asia/Manila')::date, 'Nowhere Unknown Site', '{"chlorineResidual":"0.6","chlorineReagentSachets":2}'::jsonb, false)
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

}

export async function runSecurityHardeningAndOrgChart(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, opId, subUserId, viewerUserId } = ctx;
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
         values ($1, $2, 'pump_monitoring', (now() at time zone 'Asia/Manila')::date, 'verified', false)`,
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
         values ($1, $2, 'pump_monitoring', (now() at time zone 'Asia/Manila')::date, 'submitted', false)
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
         values ($1, $2, 'pump_monitoring', (now() at time zone 'Asia/Manila')::date, 'submitted', false)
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
           values ($1, $2, 'pump_monitoring', (now() at time zone 'Asia/Manila')::date, $3, $4, false)`,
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
         values ($1, $2, 'pump_monitoring', (now() at time zone 'Asia/Manila')::date, 10.775, 122.541, false)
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
    '078_accomplishment_reminders_and_nudge.sql',
    '079_shift_window_accomplishment_reminders.sql',
    '080_incident_noted_reedit.sql',
    '081_incident_flag_noted_return.sql',
    '082_table_driven_setup_health.sql',
    '083_followup_job_orders_and_head_dispatch.sql',
    '084_proxy_activity_edit_and_lead_compliance.sql',
    '085_admin_proxy_activity_verification.sql',
    '086_job_order_submit_and_verify_workflow.sql',
    '087_bulk_job_order_grouped_notifications.sql',
    '088_bulk_job_order_dispatch_roles.sql',
    '089_consumable_movement_notes.sql',
    '090_one_accomplishment_report_per_shift.sql',
    '091_allow_pm_task_link_sync.sql',
  ]) {
    await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'));
  }

  // Re-running 082 must be strictly idempotent (ON CONFLICT DO UPDATE)
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '082_table_driven_setup_health.sql'), 'utf8'));

  // 69g + 71e + 72 + 74 + 76 + 78 + 79 + 82..87: setup_health() includes migration 69..87 probes and all pass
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
  const m78Checks = health69.checks.filter((c) => c.migration === 78);
  assert.equal(m78Checks.length, 4, 'setup_health() should report all 4 migration 078 probes');
  const m79Checks = health69.checks.filter((c) => c.migration === 79);
  assert.equal(m79Checks.length, 1, 'setup_health() should report migration 079 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 80).length, 1, 'setup_health() should report migration 080 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 81).length, 1, 'setup_health() should report migration 081 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 82).length, 1, 'setup_health() should report migration 082 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 83).length, 3, 'setup_health() should report migration 083 probes');
  assert.equal(health69.checks.filter((c) => c.migration === 84).length, 2, 'setup_health() should report migration 084 probes');
  assert.equal(health69.checks.filter((c) => c.migration === 85).length, 1, 'setup_health() should report migration 085 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 86).length, 2, 'setup_health() should report migration 086 probes');
  assert.equal(health69.checks.filter((c) => c.migration === 87).length, 2, 'setup_health() should report migration 087 probes');
  assert.equal(health69.checks.filter((c) => c.migration === 88).length, 1, 'setup_health() should report migration 088 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 89).length, 1, 'setup_health() should report migration 089 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 90).length, 1, 'setup_health() should report migration 090 probe');
  assert.equal(health69.checks.filter((c) => c.migration === 91).length, 1, 'setup_health() should report migration 091 probe');
  assert.deepEqual(
    health69.checks.filter((c) => !c.ok),
    [],
    'every setup_health() probe must pass after migration 091',
  );
  assert.deepEqual(
    health69.checks.filter((c) => c.migration >= 67 && c.migration !== 69).map((c) => c.migration),
    [67, 68, 70, 71, 71, 71, 71, 72, 72, 72, 73, 74, 74, 74, 75, 76, 76, 76, 76, 77, 78, 78, 78, 78, 79, 80, 81, 82, 83, 83, 83, 84, 84, 85, 86, 86, 87, 87, 88, 89, 90, 91],
    'setup_health() should probe migrations 067, 068, 070, 071, 072, 073, 074, 075, 076, 077, 078, 079, 080, 081, 082, 083, 084, 085, 086, 087, 088, 089, 090 and 091',
  );

  // 82: Future migrations can register a probe row in setup_health_probes without redefining setup_health()
  await setAuthUid(db, null);
  await db.query(
    `insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
     values (999, 'missing_future_table_probe', 'table_exists', '{"table":"definitely_does_not_exist_999"}'::jsonb)`,
  );
  const dynamicHealth = await runAs(adminId, async () => {
    const r = await db.query<{ h: { checks: Array<{ migration: number; object: string; ok: boolean }> } }>(
      `select setup_health() as h`,
    );
    return r.rows[0].h;
  });
  const futureProbe = dynamicHealth.checks.find((c) => c.migration === 999);
  assert.deepEqual(futureProbe, { migration: 999, object: 'missing_future_table_probe', ok: false });
  await setAuthUid(db, null);
  await db.query(`delete from public.setup_health_probes where migration_num = 999`);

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

}

export async function runMeterRemarksIncidentsAndFinalPolicyAudit(ctx: SqlIntegrationContext) {
  const { db, runAs, assertBlockedSql, adminId, mgr1Id, orgId, opId, subOpId, subUserId, assignedUserId, schedUserId, viewerUserId } = ctx;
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

  // 080: a Noted report is no longer locked, but any edit must send it back to Pending Note
  await assert.rejects(
    runAs(adminId, () =>
      db.query(`update incident_reports set location = 'TAMPERED' where id = $1`, [incDraft.id]),
    ),
    /sends it back to Pending Note/i,
  );

  // 080: a Head edits the noted report (stays 'submitted'); noted data is cleared and the reporter's
  // original Prepared-by signature is kept (a Head must not stamp their own signature as preparer)
  const headEdit = (
    await runAs(
      mgr1Id,
      () =>
        db.query<{
          status: string; location: string; noted_by: string | null; noted_at: string | null;
          noted_by_name: string | null; noted_signature_data: string | null; prepared_signature_data: string | null;
        }>(
          `update incident_reports set status = 'submitted', location = 'Pavia Plant, ILOILO' where id = $1
           returning status, location, noted_by, noted_at, noted_by_name, noted_signature_data, prepared_signature_data`,
          [incDraft.id],
        ),
      true,
    )
  ).rows[0];
  assert.equal(headEdit.status, 'submitted');
  assert.equal(headEdit.location, 'Pavia Plant, ILOILO');
  assert.equal(headEdit.noted_by, null);
  assert.equal(headEdit.noted_at, null);
  assert.equal(headEdit.noted_by_name, null);
  assert.equal(headEdit.noted_signature_data, null, 'editing a noted report must clear the head signature');
  assert.equal(headEdit.prepared_signature_data, opSigData, 'a head edit must keep the reporter signature');

  // 080: the Head can note it again, then the reporter re-edits it herself
  await runAs(mgr1Id, () => db.query(`update incident_reports set status = 'noted' where id = $1`, [incDraft.id]), true);
  const reporterEdit = (
    await runAs(
      subUserId,
      () =>
        db.query<{ status: string; incident_details: string; noted_by: string | null; noted_signature_data: string | null; prepared_signature_data: string | null }>(
          `update incident_reports
             set status = 'submitted', incident_details = 'Revised after noting.', noted_signature_data = 'data:image/png;base64,SPOOFED'
           where id = $1
           returning status, incident_details, noted_by, noted_signature_data, prepared_signature_data`,
          [incDraft.id],
        ),
      true,
    )
  ).rows[0];
  assert.equal(reporterEdit.status, 'submitted');
  assert.equal(reporterEdit.incident_details, 'Revised after noting.');
  assert.equal(reporterEdit.noted_by, null);
  assert.equal(reporterEdit.noted_signature_data, null);
  assert.equal(reporterEdit.prepared_signature_data, opSigData);
  await setAuthUid(db, null);
  const revisedNotifs = await db.query<{ user_id: string }>(
    `select user_id from notifications where kind = 'incident_submitted' and title = 'Noted Incident Report Revised' and user_id = $1`,
    [mgr1Id],
  );
  assert.ok(revisedNotifs.rows.length >= 1, 'heads must be told that a noted report was revised');

  // 080: once back in Pending Note the reporter can no longer touch it (RLS hides it from their updates)
  const reporterNote = await runAs(subUserId, () =>
    db.query(`update incident_reports set status = 'noted' where id = $1`, [incDraft.id]),
  );
  assert.equal(reporterNote.affectedRows ?? 0, 0, 'reporter must not be able to note a report');

  // 081: the approver flags a Noted report; it goes back to its creator, who edits and resubmits
  await runAs(mgr1Id, () => db.query(`update incident_reports set status = 'noted' where id = $1`, [incDraft.id]), true);
  await assert.rejects(
    runAs(subUserId, () =>
      db.query(`update incident_reports set status = 'returned', return_note = 'self flag' where id = $1`, [incDraft.id]),
    ),
    /Only department heads or admins can flag/i,
  );
  await assert.rejects(
    runAs(mgr1Id, () => db.query(`update incident_reports set status = 'returned' where id = $1`, [incDraft.id])),
    /provide a return note/i,
  );
  await assert.rejects(
    runAs(mgr1Id, () =>
      db.query(
        `update incident_reports set status = 'returned', return_note = 'Fix it', location = 'TAMPERED' where id = $1`,
        [incDraft.id],
      ),
    ),
    /contents cannot be altered while flagging/i,
  );
  const flagged = (
    await runAs(
      mgr1Id,
      () =>
        db.query<{ status: string; return_note: string | null; noted_by: string | null; noted_signature_data: string | null; reported_by: string }>(
          `update incident_reports set status = 'returned', return_note = 'Attach the feeder panel photo.' where id = $1
           returning status, return_note, noted_by, noted_signature_data, reported_by`,
          [incDraft.id],
        ),
      true,
    )
  ).rows[0];
  assert.equal(flagged.status, 'returned');
  assert.equal(flagged.return_note, 'Attach the feeder panel photo.');
  assert.equal(flagged.noted_by, null, 'flagging must clear the noting');
  assert.equal(flagged.noted_signature_data, null);
  await setAuthUid(db, null);
  const flagNotifs = await db.query<{ user_id: string; body: string }>(
    `select user_id, body from notifications where kind = 'incident_returned' and title = 'Incident Report Flagged for Revision'`,
  );
  assert.deepEqual(
    flagNotifs.rows.map((n) => n.user_id),
    [flagged.reported_by],
    'only the creator of the report is told it was flagged',
  );
  assert.equal(flagNotifs.rows[0].body, 'Attach the feeder panel photo.');
  const resubmitted = (
    await runAs(
      subUserId,
      () =>
        db.query<{ status: string; return_note: string | null }>(
          `update incident_reports set status = 'submitted', incident_details = 'Revised after flag.' where id = $1 returning status, return_note`,
          [incDraft.id],
        ),
      true,
    )
  ).rows[0];
  assert.equal(resubmitted.status, 'submitted', 'the creator resubmits a flagged report');
  assert.equal(resubmitted.return_note, null);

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
  // 081: an admin notes it, but the head still cannot flag their own report
  await runAs(adminId, () => db.query(`update incident_reports set status = 'noted' where id = $1`, [mgrOwnInc.id]), true);
  await assert.rejects(
    runAs(mgr1Id, () =>
      db.query(`update incident_reports set status = 'returned', return_note = 'x' where id = $1`, [mgrOwnInc.id]),
    ),
    /cannot flag your own incident report/i,
  );

  // Cleanup 076 test records
  await setAuthUid(db, null);
  await db.query(`delete from incident_reports where id in ($1, $2)`, [incDraft.id, mgrOwnInc.id]);
  await db.query(`delete from notifications where kind in ('incident_submitted', 'incident_noted', 'incident_returned')`);

  // 083: Follow-up tasks & Department Head (manager) real job_orders dispatch
  await setAuthUid(db, null);
  const srcAct = (
    await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, lead_operator_id, site_or_well, activity_type, status, is_sample)
       values ($1, $2, $3, 'Pavia Plant', 'chlorine_refill', 'flagged', false)
       returning id`,
      [orgId, assignedUserId, opId],
    )
  ).rows[0];

  // Manager can create a real follow-up job order linked to a real activity and notify assigned operators
  const headJo = (
    await runAs(
      mgr1Id,
      () =>
        db.query<{ id: string; jo_number: string; source_activity_id: string | null; status: string }>(
          `insert into job_orders (
             organization_id, jo_number, title, activity_type, priority, site_or_well,
             description, assigned_operator_ids, status, source_activity_id, created_by, is_sample
           ) values (
             $1, 'AUTO', 'Declog chlorine dosing pump', 'equipment_repair', 'high', 'Pavia Plant',
             'Dosing line clogged during refill check', array[$2]::uuid[], 'pending', $3, $4, false
           ) returning id, jo_number, source_activity_id, status`,
          [orgId, opId, srcAct.id, mgr1Id],
        ),
      true,
    )
  ).rows[0];
  assert.ok(headJo.jo_number.startsWith('JO-'), 'manager follow-up should auto-generate JO-YYYYMM-NNN number');
  assert.equal(headJo.source_activity_id, srcAct.id);
  assert.equal(headJo.status, 'pending');

  // Assigned operator receives follow-up notification
  const followUpNotif = await db.query<{ kind: string; title: string; href: string | null }>(
    `select kind, title, href from notifications where user_id = $1 and kind = 'job_order_followup'`,
    [assignedUserId],
  );
  assert.equal(followUpNotif.rows.length, 1, 'assigned operator should receive job_order_followup notification');
  assert.ok(followUpNotif.rows[0].title.includes(headJo.jo_number));
  assert.equal(followUpNotif.rows[0].href, '/activities');

  // Manager can update a real job order, cannot flip is_sample, and cannot delete a real job order
  await runAs(
    mgr1Id,
    () => db.query(`update job_orders set priority = 'medium' where id = $1`, [headJo.id]),
    true,
  );
  await assert.rejects(
    runAs(mgr1Id, () => db.query(`update job_orders set is_sample = true where id = $1`, [headJo.id])),
    /Sample flag and expiry cannot be modified/i,
  );
  await assertBlockedSql(
    mgr1Id,
    `delete from job_orders where id = $1`,
    [headJo.id],
    'manager cannot delete real job_orders',
  );

  // Scheduler and viewer remain blocked from inserting real job_orders
  await assertBlockedSql(
    schedUserId,
    `insert into job_orders (organization_id, jo_number, title, activity_type, assigned_operator_ids, created_by, is_sample)
     values ($1, 'AUTO', 'Scheduler JO', 'equipment_repair', '{}', $2, false)`,
    [orgId, schedUserId],
    'scheduler cannot insert real job_orders',
  );
  await assertBlockedSql(
    viewerUserId,
    `insert into job_orders (organization_id, jo_number, title, activity_type, assigned_operator_ids, created_by, is_sample)
     values ($1, 'AUTO', 'Viewer JO', 'equipment_repair', '{}', $2, false)`,
    [orgId, viewerUserId],
    'viewer cannot insert real job_orders',
  );

  // Cleanup 083 test records
  await setAuthUid(db, null);
  await db.query(`delete from notifications where kind in ('job_order_followup', 'job_order_assigned')`);
  await db.query(`delete from job_orders where id = $1`, [headJo.id]);
  await db.query(`delete from daily_activities where id = $1`, [srcAct.id]);

  // 084: Proxy-logged activity edit for Lead Operator & lead-first accomplishment reminders
  const proxyDate = '2030-01-15';
  const proxyAct = (
    await runAs(
      adminId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, lead_operator_id, site_or_well, activity_type, activity_date, notes, status, is_sample)
           values ($1, $2, $3, 'Pavia Plant', 'pump_monitoring', $4, 'Logged by admin for operator', 'submitted', false)
           returning id`,
          [orgId, adminId, opId, proxyDate],
        ),
      true,
    )
  ).rows[0];

  // Assigned Lead Operator (assignedUserId -> opId) can edit unverified proxy log notes, but not reassign creator or delete
  await runAs(
    assignedUserId,
    () => db.query(`update daily_activities set notes = 'Updated by lead operator' where id = $1`, [proxyAct.id]),
    true,
  );
  const editedProxy = await db.query<{ notes: string }>(`select notes from daily_activities where id = $1`, [proxyAct.id]);
  assert.equal(editedProxy.rows[0]?.notes, 'Updated by lead operator');
  await assert.rejects(
    runAs(assignedUserId, () => db.query(`update daily_activities set logged_by = $2 where id = $1`, [proxyAct.id, assignedUserId])),
    /creator cannot be reassigned/i,
  );
  const delByLead = await runAs(
    assignedUserId,
    () => db.query(`delete from daily_activities where id = $1 returning id`, [proxyAct.id]),
    true,
  );
  assert.equal(delByLead.rows.length, 0, 'lead operator cannot delete an admin-created log');

  // Unrelated operator (subUserId) cannot update the proxy log
  const updByOther = await runAs(
    subUserId,
    () => db.query(`update daily_activities set notes = 'Hijack' where id = $1 returning id`, [proxyAct.id]),
    true,
  );
  assert.equal(updByOther.rows.length, 0, 'other operator must not edit someone else lead log');

  // Reminder targets assignedUserId (Lead) and NOT adminId (proxy logged_by)
  await setAuthUid(db, null);
  await db.query(`delete from notifications where kind = 'report_reminder'`);
  await db.query(`select generate_accomplishment_reminders(null, (($1::date + 2)::timestamp at time zone 'Asia/Manila'))`, [proxyDate]);
  const proxyReminders = await db.query<{ user_id: string }>(
    `select user_id from notifications where kind = 'report_reminder'`,
  );
  assert.equal(proxyReminders.rows.some((r) => r.user_id === assignedUserId), true, 'Lead operator should receive reminder for proxy log');
  assert.equal(proxyReminders.rows.some((r) => r.user_id === adminId), false, 'Admin proxy submitter must NOT receive Missing reminder');

  await db.query(`delete from notifications where kind = 'report_reminder'`);
  await db.query(`delete from daily_activities where id = $1`, [proxyAct.id]);

  // 85: Admin can verify a real proxy log created on behalf of another lead operator, while self-verification stays blocked
  const sql85 = fs.readFileSync(path.join(MIGRATIONS_DIR, '085_admin_proxy_activity_verification.sql'), 'utf8');
  await db.exec(sql85);
  await db.exec(sql85); // idempotent re-run

  // Admin proxy-logged for opId (another operator) -> Admin CAN verify
  const proxyForVerify = await runAs(
    adminId,
    () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, status, is_sample)
         values ($1, $2, $3, 'pump_monitoring', $4, 'submitted', false)
         returning id`,
        [orgId, adminId, opId, proxyDate],
      ),
    true,
  );
  const verifiedProxy = await runAs(
    adminId,
    () =>
      db.query<{ status: string; verified_by: string }>(
        `update daily_activities set status = 'verified', verified_at = now() where id = $1 returning status, verified_by`,
        [proxyForVerify.rows[0].id],
      ),
    true,
  );
  assert.equal(verifiedProxy.rows[0]?.status, 'verified', 'admin must be able to verify real proxy log for another operator');
  assert.equal(verifiedProxy.rows[0]?.verified_by, adminId);

  // Admin own log with NULL lead_operator_id -> STILL blocked (including backfilling lead_operator_id during verify)
  const adminNullLead = await runAs(
    adminId,
    () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, status, is_sample)
         values ($1, $2, null, 'pump_monitoring', $3, 'submitted', false)
         returning id`,
        [orgId, adminId, proxyDate],
      ),
    true,
  );
  await assert.rejects(
    runAs(adminId, () =>
      db.query(`update daily_activities set status = 'verified', lead_operator_id = $2 where id = $1`, [adminNullLead.rows[0].id, opId]),
    ),
    /cannot verify your own activity log/i,
    'admin cannot verify own log whose lead_operator_id was null',
  );

  // Admin own log assigned to admin's own operator_id -> STILL blocked
  await setAuthUid(db, null);
  const prevAdminOp = await db.query<{ operator_id: string | null }>(`select operator_id from user_profiles where id = $1`, [adminId]);
  await db.query(`update user_profiles set operator_id = $2 where id = $1`, [adminId, subOpId]);
  try {
    const adminSelfLead = await runAs(
      adminId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, status, is_sample)
           values ($1, $2, $3, 'pump_monitoring', $4, 'submitted', false)
           returning id`,
          [orgId, adminId, subOpId, proxyDate],
        ),
      true,
    );
    await assert.rejects(
      runAs(adminId, () => db.query(`update daily_activities set status = 'verified' where id = $1`, [adminSelfLead.rows[0].id])),
      /cannot verify your own activity log/i,
      'admin cannot verify own log assigned to admin own operator_id',
    );
    await setAuthUid(db, null);
    await db.query(`delete from daily_activities where id = $1`, [adminSelfLead.rows[0].id]);
  } finally {
    await setAuthUid(db, null);
    await db.query(`update user_profiles set operator_id = $2 where id = $1`, [adminId, prevAdminOp.rows[0]?.operator_id ?? null]);
  }

  // Non-admin (e.g. scheduler) remains blocked from verifying a log they created even if lead_operator_id is set
  await setAuthUid(db, null);
  const schedLog = await db.query<{ id: string }>(
    `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, status, is_sample)
     values ($1, $2, $3, 'pump_monitoring', $4, 'submitted', false)
     returning id`,
    [orgId, schedUserId, opId, proxyDate],
  );
  await assert.rejects(
    runAs(schedUserId, () => db.query(`update daily_activities set status = 'verified' where id = $1`, [schedLog.rows[0].id])),
    /cannot verify your own activity log/i,
    'non-admin supervisor must still be blocked from verifying a log they created',
  );

  // Admin-logged sample proxy log remains blocked from verification
  const adminSampleProxy = await runAs(
    adminId,
    () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, activity_date, status, is_sample)
         values ($1, $2, $3, 'pump_monitoring', $4, 'submitted', true)
         returning id`,
        [orgId, adminId, opId, proxyDate],
      ),
    true,
  );
  await assert.rejects(
    runAs(adminId, () => db.query(`update daily_activities set status = 'verified' where id = $1`, [adminSampleProxy.rows[0].id])),
    /cannot verify your own activity log/i,
    'admin cannot self-verify a sample proxy log',
  );

  const health85 = await runAs(adminId, async () => {
    const r = await db.query<{ h: { checks: Array<{ migration: number; object: string; ok: boolean }> } }>(
      `select setup_health() as h`,
    );
    return r.rows[0].h;
  });
  assert.deepEqual(
    health85.checks.filter((c) => (c.migration === 71 || c.migration === 85) && !c.ok),
    [],
    'migration 071 and 085 probes must all pass after migration 085',
  );

  await setAuthUid(db, null);
  await db.query(`delete from daily_activities where id = any($1::uuid[])`, [
    [proxyForVerify.rows[0].id, adminNullLead.rows[0].id, schedLog.rows[0].id, adminSampleProxy.rows[0].id],
  ]);

  // 86: Job Order Submit -> Verify -> Auto-Close workflow, operator submit-only guard, scheduler verify, and manual JO #
  const sql86 = fs.readFileSync(path.join(MIGRATIONS_DIR, '086_job_order_submit_and_verify_workflow.sql'), 'utf8');
  await db.exec(sql86);
  await db.exec(sql86); // idempotent re-run

  // Head/Admin can insert standalone JO with manual JO number; duplicate manual number is rejected (23505)
  const manualJo = await runAs(
    mgr1Id,
    () =>
      db.query<{ id: string; jo_number: string }>(
        `insert into job_orders (organization_id, jo_number, title, assigned_operator_ids, created_by, is_sample)
         values ($1, 'JO-MANUAL-2026-086', 'Manual JO Test', array[$2]::uuid[], $3, false)
         returning id, jo_number`,
        [orgId, opId, mgr1Id],
      ),
    true,
  );
  assert.equal(manualJo.rows[0]?.jo_number, 'JO-MANUAL-2026-086');
  await assert.rejects(
    runAs(adminId, () =>
      db.query(
        `insert into job_orders (organization_id, jo_number, title, created_by, is_sample)
         values ($1, 'JO-MANUAL-2026-086', 'Duplicate Manual JO', $2, false)`,
        [orgId, adminId],
      ),
    ),
    /duplicate key|unique constraint/i,
    'duplicate manual jo_number must fail unique constraint',
  );

  const jo86Id = manualJo.rows[0].id;
  // Operator cannot mark JO completed or cancelled, CAN submit for verification
  await assert.rejects(
    runAs(assignedUserId, () => db.query(`update job_orders set status = 'completed' where id = $1`, [jo86Id])),
    /must submit job orders for verification/i,
  );
  await assert.rejects(
    runAs(assignedUserId, () => db.query(`update job_orders set status = 'cancelled' where id = $1`, [jo86Id])),
    /Only supervisors can cancel job orders/i,
  );
  await runAs(assignedUserId, () => db.query(`update job_orders set status = 'submitted', completed_at = now() where id = $1`, [jo86Id]), true);

  // Linked activity logged by operator & verified by supervisor auto-closes submitted JO; flagging returns to in_progress; undo restores submitted
  const linkedAct86 = await runAs(
    assignedUserId,
    () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, lead_operator_id, job_order_id, activity_type, activity_date, status, is_sample)
         values ($1, $2, $3, $4, 'equipment_repair', '2026-12-14', 'submitted', false)
         returning id`,
        [orgId, assignedUserId, opId, jo86Id],
      ),
    true,
  );
  await runAs(mgr1Id, () => db.query(`update daily_activities set status = 'verified', verified_at = now() where id = $1`, [linkedAct86.rows[0].id]), true);
  await setAuthUid(db, null);
  const joAfterActVerify = (await db.query<{ status: string }>(`select status from job_orders where id = $1`, [jo86Id])).rows[0];
  assert.equal(joAfterActVerify?.status, 'completed', 'verifying linked activity must auto-close submitted JO');

  // Reopen/undo verified activity (<10m) returns JO from completed -> submitted; operator still cannot reopen completed JO directly
  await runAs(mgr1Id, () => db.query(`update daily_activities set status = 'submitted', verified_by = null, verified_at = null, verified_signature_data = null where id = $1`, [linkedAct86.rows[0].id]), true);
  await setAuthUid(db, null);
  assert.equal((await db.query<{ status: string }>(`select status from job_orders where id = $1`, [jo86Id])).rows[0]?.status, 'submitted');

  // Flagging linked activity returns submitted JO -> in_progress
  await runAs(mgr1Id, () => db.query(`update daily_activities set status = 'flagged', review_note = 'Check valve' where id = $1`, [linkedAct86.rows[0].id]), true);
  await setAuthUid(db, null);
  assert.equal((await db.query<{ status: string }>(`select status from job_orders where id = $1`, [jo86Id])).rows[0]?.status, 'in_progress');

  // Partial Still-Down attempt: activity verified while JO stays in_progress must NOT auto-close JO
  await runAs(assignedUserId, () => db.query(`update daily_activities set status = 'submitted' where id = $1`, [linkedAct86.rows[0].id]), true);
  // Reset back to in_progress first, verify activity, ensure JO remains in_progress when intentionally kept open
  await setAuthUid(db, null);
  await db.query(`update job_orders set status = 'in_progress', completed_at = null where id = $1`, [jo86Id]);
  await runAs(mgr1Id, () => db.query(`update daily_activities set status = 'verified', verified_at = now() where id = $1`, [linkedAct86.rows[0].id]), true);
  await setAuthUid(db, null);
  assert.equal((await db.query<{ status: string }>(`select status from job_orders where id = $1`, [jo86Id])).rows[0]?.status, 'in_progress');

  // Scheduler can verify & close a submitted real JO, but cannot change title; operator cannot reopen completed JO
  await setAuthUid(db, null);
  await db.query(`update job_orders set status = 'submitted' where id = $1`, [jo86Id]);
  await assert.rejects(
    runAs(schedUserId, () => db.query(`update job_orders set title = 'Tamper' where id = $1`, [jo86Id])),
    /only verify or return real job orders/i,
  );
  await runAs(schedUserId, () => db.query(`update job_orders set status = 'completed' where id = $1`, [jo86Id]), true);
  await assert.rejects(
    runAs(assignedUserId, () => db.query(`update job_orders set status = 'in_progress' where id = $1`, [jo86Id])),
    /Only supervisors can reopen completed or cancelled job orders/i,
  );

  const health86 = await runAs(adminId, async () => (await db.query<{ h: { checks: Array<{ migration: number; ok: boolean }> } }>(`select setup_health() as h`)).rows[0].h);
  assert.deepEqual(health86.checks.filter((c) => c.migration === 86 && !c.ok), []);

  await setAuthUid(db, null);
  await db.query(`delete from daily_activities where id = $1`, [linkedAct86.rows[0].id]);
  await db.query(`delete from job_orders where id = $1`, [jo86Id]);

  // 87: Bulk Job Order intake RPC (`create_bulk_job_orders`) + 1 grouped notification per fieldman
  const sql87 = fs.readFileSync(path.join(MIGRATIONS_DIR, '087_bulk_job_order_grouped_notifications.sql'), 'utf8');
  await db.exec(sql87);
  await db.exec(sql87); // idempotent re-run

  // Operators & viewers cannot execute create_bulk_job_orders
  await assert.rejects(
    runAs(subUserId, () =>
      db.query(
        `select create_bulk_job_orders($1::jsonb, 'disconnection', 'Unauthorized')`,
        [JSON.stringify([{ jo_number: 'BULK-87-UNAUTH', title: 'Test' }])],
      ),
    ),
    /Permission denied/i,
  );

  // 88: Schedulers cannot insert real job orders (RLS), so the SECURITY DEFINER bulk RPC must not let them either
  const sql88 = fs.readFileSync(path.join(MIGRATIONS_DIR, '088_bulk_job_order_dispatch_roles.sql'), 'utf8');
  await db.exec(sql88);
  await db.exec(sql88); // idempotent re-run
  await assert.rejects(
    runAs(schedUserId, () =>
      db.query(
        `select create_bulk_job_orders($1::jsonb, 'disconnection', 'Scheduler bypass')`,
        [JSON.stringify([{ jo_number: 'BULK-87-SCHED', title: 'Scheduler bypass' }])],
      ),
    ),
    /Permission denied/i,
    'scheduler must not create real job orders through the bulk RPC',
  );
  assert.equal(
    (await db.query(`select 1 from job_orders where jo_number = 'BULK-87-SCHED'`)).rows.length,
    0,
    'the rejected scheduler call must not leave a job order behind',
  );

  // Resolve area IDs for BAR in orgId (seed temporarily if absent so summary tests both area + General)
  await setAuthUid(db, null);
  let createdBarAreaId: string | null = null;
  let barAreaId = (
    await db.query<{ id: string }>(`select id from area_codes where organization_id = $1 and code = 'BAR' limit 1`, [orgId])
  ).rows[0]?.id ?? null;
  if (!barAreaId) {
    barAreaId = (
      await db.query<{ id: string }>(
        `insert into area_codes (organization_id, code, name, category) values ($1, 'BAR', 'Sta. Barbara', 'station') returning id`,
        [orgId],
      )
    ).rows[0].id;
    createdBarAreaId = barAreaId;
  }

  // Manager imports 3 rows: 2 for opId (BAR + general), 1 duplicate JO that fails inside loop without aborting the rest
  await db.query(`delete from notifications where user_id in ($1, $2) and title like 'Bulk Job Orders Assigned:%'`, [assignedUserId, subUserId]);
  const bulkRows87 = [
    {
      jo_number: 'BULK-87-01',
      title: 'Disconnection · BAR001',
      priority: 'medium',
      area_code_id: barAreaId,
      site_or_well: 'BAR Phase 1',
      account_number: 'BAR001',
      assigned_operator_ids: [opId],
      estimated_hours: 24,
    },
    {
      jo_number: 'BULK-87-02',
      title: 'Disconnection · GEN002',
      priority: 'high',
      area_code_id: null,
      site_or_well: 'General',
      account_number: 'GEN002',
      assigned_operator_ids: [opId, subOpId],
      estimated_hours: 24,
    },
    {
      jo_number: 'BULK-87-01', // duplicate within same batch -> caught cleanly
      title: 'Duplicate row',
      priority: 'low',
      assigned_operator_ids: [opId],
    },
  ];

  const bulkRes87 = (
    await runAs(
      mgr1Id,
      () =>
        db.query<{ res: { created: Array<{ id: string; jo_number: string }>; failed: Array<{ joNumber: string; error: string }> } }>(
          `select create_bulk_job_orders($1::jsonb, 'disconnection', 'Morning List') as res`,
          [JSON.stringify(bulkRows87)],
        ),
      true,
    )
  ).rows[0].res;

  assert.equal(bulkRes87.created.length, 2, '2 valid bulk JOs should be created');
  assert.equal(bulkRes87.failed.length, 1, 'duplicate row in batch should fail gracefully');
  assert.equal(bulkRes87.failed[0].joNumber, 'BULK-87-01');

  await setAuthUid(db, null);
  // Each assigned fieldman receives ONE grouped notification (not per-JO spam)
  const opNotifs87 = (
    await db.query<{ title: string; body: string }>(
      `select title, body from notifications where user_id = $1 and title like 'Bulk Job Orders Assigned:%'`,
      [assignedUserId],
    )
  ).rows;
  assert.equal(opNotifs87.length, 1, 'opId must receive exactly 1 grouped bulk notification');
  assert.equal(opNotifs87[0].title, 'Bulk Job Orders Assigned: 2 Disconnections');
  assert.equal(opNotifs87[0].body, 'BAR (1), General (1) · Batch: Morning List');

  const subNotifs87 = (
    await db.query<{ title: string }>(
      `select title from notifications where user_id = $1 and title like 'Bulk Job Orders Assigned:%'`,
      [subUserId],
    )
  ).rows;
  assert.equal(subNotifs87.length, 1, 'subOpId must receive exactly 1 grouped bulk notification');
  assert.equal(subNotifs87[0].title, 'Bulk Job Orders Assigned: 1 Disconnection');

  const perRowSpams87 = (
    await db.query<{ c: number }>(
      `select count(*)::int as c from notifications where user_id = $1 and title like 'New Job Order Assigned: BULK-87-%'`,
      [assignedUserId],
    )
  ).rows[0].c;
  assert.equal(perRowSpams87, 0, 'per-row trigger notifications must be suppressed during bulk import');

  const health87 = await runAs(adminId, async () => (await db.query<{ h: { checks: Array<{ migration: number; ok: boolean }> } }>(`select setup_health() as h`)).rows[0].h);
  assert.deepEqual(health87.checks.filter((c) => c.migration === 87 && !c.ok), []);

  await setAuthUid(db, null);
  await db.query(`delete from notifications where user_id in ($1, $2) and title like 'Bulk Job Orders Assigned:%'`, [assignedUserId, subUserId]);
  await db.query(`delete from job_orders where id = any($1::uuid[])`, [bulkRes87.created.map((r) => r.id)]);
  if (createdBarAreaId) {
    await db.query(`delete from area_codes where id = $1`, [createdBarAreaId]);
  }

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

  const finalTables = await db.query<{ tablename: string; rls_enabled: boolean }>(
    `select c.relname::text as tablename, c.relrowsecurity as rls_enabled
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
     order by c.relname`,
  );
  for (const tbl of finalTables.rows) {
    assert.equal(tbl.rls_enabled, true, `Table public.${tbl.tablename} must have RLS enabled`);
    const count = (policiesByTable076.get(tbl.tablename) ?? []).length;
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
}
