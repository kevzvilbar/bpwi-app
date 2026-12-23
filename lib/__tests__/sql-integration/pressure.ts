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
