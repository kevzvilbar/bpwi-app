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
    await assert.rejects(db.query('update pm_locations set pressure_min_psi=61 where id=$1',[point.id]), /check constraint/);
  });
}
