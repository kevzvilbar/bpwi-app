import assert from 'node:assert/strict';
import { setAuthUid, runInRollbackWithMigrations, type SqlIntegrationContext } from './context.ts';

export async function checkPressure({ db, orgId, adminId }: SqlIntegrationContext) {
  await runInRollbackWithMigrations(db, async () => {
    await setAuthUid(db, adminId);
    await db.exec('set local role authenticated');
    const point = (await db.query<{id:string}>(`
      insert into pm_locations (organization_id, name, area_code, site_type, pressure_min_psi)
      values ($1,'Far end block 12','BAR','zone',7) returning id`, [orgId])).rows[0];
    const add = (psi: number, name = 'Far end block 12') => db.query<{id:string; details: Record<string,unknown>}>(`
      insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, details, activity_date, status)
      values ($1,$2,'pressure_monitoring',$3,$4::jsonb,current_date,'submitted') returning id,details`,
      [orgId, adminId, name, JSON.stringify({ pressurePsi: psi, minimumPsi: 1, pressureArea: 'LEG' })]);
    const row = (await add(0)).rows[0];
    assert.deepEqual(row.details, { pressurePsi: 0, minimumPsi: 7, pressurePointId: point.id, pressureArea: 'BAR' });
    await db.query('update pm_locations set pressure_min_psi=5 where id=$1',[point.id]);
    const edited = await db.query(`update daily_activities set details='{"pressurePsi":4}' where id=$1 returning details->'minimumPsi' as minimum`,[row.id]);
    assert.deepEqual(edited.rows, [{ minimum: 7 }]);
    assert.equal((await add(5)).rows[0].details.minimumPsi,5);
    await db.exec('savepoint bad_input');
    await assert.rejects(add(-1), /zero or more PSI/);
    await db.exec('rollback to bad_input');
    await assert.rejects(add(6,'Pavia Plant'), /active pressure monitoring point/);
    await db.exec('rollback to bad_input');
    const flag = await db.query('update pm_locations set pressure_far_end=true where id=$1 returning pressure_far_end',[point.id]);
    assert.deepEqual(flag.rows, [{ pressure_far_end: true }]);
    // Name matching ignores case and spacing; a later rename or deactivation never restamps old logs.
    const spaced = (await add(8, '  FAR END block 12 ')).rows[0];
    assert.equal(spaced.details.pressurePointId, point.id);
    await db.query("update pm_locations set name='Block 12 (renamed)' where id=$1",[point.id]);
    const afterRename = await db.query<{details:Record<string,unknown>}>(`update daily_activities set details=details||'{"pressurePsi":9}' where id=$1 returning details`,[spaced.id]);
    assert.equal(afterRename.rows[0].details.pressurePointId, point.id);
    await db.exec('savepoint renamed');
    await assert.rejects(add(8), /active pressure monitoring point/);
    await db.exec('rollback to renamed');
    await db.query("update pm_locations set name='Far end block 12' where id=$1",[point.id]);
    await db.query('update pm_locations set is_active=false where id=$1',[point.id]);
    await db.exec('savepoint inactive');
    await assert.rejects(add(8), /active pressure monitoring point/);
    await db.exec('rollback to inactive');
    await db.query('update pm_locations set is_active=true where id=$1',[point.id]);
    // An offline device may still hold the point's old name. The saved point ID decides, so the reading is stamped
    // with the right point and the current name instead of failing on the stale text.
    await db.query("update pm_locations set name='Block 12 (renamed)' where id=$1",[point.id]);
    const stale = (await db.query<{site_or_well:string; details:Record<string,unknown>}>(`
      insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, location_id, details, activity_date, status)
      values ($1,$2,'pressure_monitoring','Far end block 12',$3,'{"pressurePsi":8}'::jsonb,current_date,'submitted')
      returning site_or_well, details`, [orgId, adminId, point.id])).rows[0];
    assert.equal(stale.site_or_well, 'Block 12 (renamed)');
    assert.equal(stale.details.pressurePointId, point.id);
    await db.exec('savepoint stale_id');
    await db.query("update pm_locations set pressure_min_psi=null where id=$1",[point.id]);
    await assert.rejects(db.query(`
      insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, location_id, details, activity_date, status)
      values ($1,$2,'pressure_monitoring','Far end block 12',$3,'{"pressurePsi":8}'::jsonb,current_date,'submitted')`,
      [orgId, adminId, point.id]), /active pressure monitoring point/);
    await db.exec('rollback to stale_id');
    await db.query("update pm_locations set name='Far end block 12' where id=$1",[point.id]);
    // A point must sit in a pressure area, and other activity types are untouched.
    await db.exec('savepoint wrong_area');
    await assert.rejects(db.query(`insert into pm_locations (organization_id,name,area_code,site_type,pressure_min_psi)
      values ($1,'Wrong area','XYZ','zone',5)`,[orgId]), /check constraint/);
    await db.exec('rollback to wrong_area');
    const pinned = await db.query('select details->>\'minimumPsi\' as m from daily_activities where id=$1',[row.id]);
    assert.deepEqual(pinned.rows, [{ m: '7' }], 'renaming a point must not restamp old readings');
    await assert.rejects(db.query('update pm_locations set pressure_min_psi=61 where id=$1',[point.id]), /check constraint/);
  });
}

export async function checkLowPressureAlerts({ db, orgId, adminId }: SqlIntegrationContext) {
  await runInRollbackWithMigrations(db, async () => {
    await setAuthUid(db, adminId);
    const point = async (name: string, farEnd: boolean) => (await db.query<{ id: string }>(`
      insert into pm_locations (organization_id, name, area_code, site_type, pressure_min_psi, pressure_far_end)
      values ($1,$2,'BAR','zone',7,$3) returning id`, [orgId, name, farEnd])).rows[0].id;
    // One user per recipient rule, plus two who must not be alerted.
    const operatorRow = (await db.query<{ id: string }>(
      `insert into operators (organization_id, full_name) values ($1,'Lead Op') returning id`, [orgId])).rows[0].id;
    const people = {
      logger: { role: 'operator', approver: false, active: true },
      lead: { role: 'operator', approver: false, active: true },
      supervisor: { role: 'manager', approver: false, active: true },
      head: { role: 'operator', approver: true, active: true },
      bystander: { role: 'operator', approver: false, active: true },
      inactiveManager: { role: 'manager', approver: false, active: false },
    };
    const ids: Record<string, string> = {};
    let n = 0;
    for (const [key, who] of Object.entries(people)) {
      const id = `00000000-0000-4000-8000-00000000a1${String(++n).padStart(2, '0')}`;
      ids[key] = id;
      const meta = JSON.stringify({ organization_id: orgId });
      await db.query(`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1,$2,$3::jsonb,$3::jsonb)`,
        [id, `${key}@pressure.test`, meta]);
      await db.query(`
        insert into user_profiles (id, organization_id, role, can_approve, is_active, operator_id)
        values ($1,$2,$3,$4,$5,$6)
        on conflict (id) do update set organization_id=$2, role=$3, can_approve=$4, is_active=$5, operator_id=$6`,
        [id, orgId, who.role, who.approver, who.active, key === 'lead' ? operatorRow : null]);
    }
    await point('Alert far end', true);
    await point('Alert near', false);
    let minute = 0;
    const add = async (psi: number, opts: { name?: string; status?: string; daysAgo?: number } = {}) =>
      (await db.query<{ id: string }>(`
        insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, details, activity_date, status, completed_at)
        values ($1,$2,'pressure_monitoring',$3,$4::jsonb,(now() at time zone 'Asia/Manila')::date - $5::int,$6,
                now() - interval '1 hour' + make_interval(mins => $7)) returning id`,
        [orgId, adminId, opts.name ?? 'Alert far end', JSON.stringify({ pressurePsi: psi }),
          opts.daysAgo ?? 0, opts.status ?? 'submitted', ++minute])).rows[0].id;
    const mine = async () => (await db.query<{ title: string; body: string; href: string }>(
      `select title, body, href from notifications where kind='pressure_low' and user_id=$1 order by created_at`, [adminId])).rows;

    await add(9);
    await add(3, { name: 'Alert near' });
    await add(3, { daysAgo: 5 });
    const draft = await add(3, { status: 'draft' });
    assert.equal((await mine()).length, 0, 'normal, near-end, old and draft readings stay quiet');

    await db.query(`update daily_activities set status='submitted' where id=$1`, [draft]);
    let rows = await mine();
    assert.equal(rows.length, 1, 'a low far-end reading alerts once it is submitted');
    assert.equal(rows[0].title, 'Low pressure: Alert far end');
    assert.match(rows[0].body, /^3 PSI, minimum 7 PSI/);
    assert.equal(rows[0].href, '/activities/pressure');

    const again = await add(2);
    await db.query(`update daily_activities set notes='rechecked' where id=$1`, [again]);
    assert.equal((await mine()).length, 1, 'the same low spell does not repeat');

    await add(8);
    await add(4);
    rows = await mine();
    assert.equal(rows.length, 2, 'a new drop after recovery alerts again');

    await db.query(`
      insert into daily_activities (organization_id, logged_by, lead_operator_id, activity_type, site_or_well, details, activity_date, status, completed_at)
      values ($1,$2,$3,'pressure_monitoring','Alert far end','{"pressurePsi":9}',(now() at time zone 'Asia/Manila')::date,'submitted', now()),
             ($1,$2,$3,'pressure_monitoring','Alert far end','{"pressurePsi":1}',(now() at time zone 'Asia/Manila')::date,'submitted', now() + interval '1 minute')`,
      [orgId, ids.logger, operatorRow]);
    const alerted = new Set((await db.query<{ user_id: string }>(
      `select user_id from notifications where kind='pressure_low' and body like '1 PSI%'`)).rows.map((r) => r.user_id));
    for (const key of ['logger', 'lead', 'supervisor', 'head']) assert.ok(alerted.has(ids[key]), `${key} is alerted`);
    assert.ok(alerted.has(adminId), 'admin is alerted');
    for (const key of ['bystander', 'inactiveManager']) assert.ok(!alerted.has(ids[key]), `${key} is not alerted`);
  });
}
