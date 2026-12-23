import assert from 'node:assert/strict';
import {recentDate, runInRollbackWithMigrations, setAuthUid, shiftDate, type SqlIntegrationContext} from './context.ts';

export async function checkPmSiteIdentity({db,orgId,adminId,opId}: SqlIntegrationContext) {
  const day=recentDate(0), nextWeek=shiftDate(day,7);
  await runInRollbackWithMigrations(db,async()=>{
    await setAuthUid(db,adminId);
    const site=(await db.query<{id:string}>("select id from pm_locations where organization_id=$1 and name='BAR Well 1'",[orgId])).rows[0].id;
    const task=(await db.query<{id:string}>(`insert into pm_tasks(organization_id,activity_type,title,locations,scheduled_date,assigned_operator_ids,status)
      values ($1,'FLUSH','Line Flushing',array['BAR Well 1'],'${day}',array[$2]::uuid[],'planned') returning id`,[orgId,opId])).rows[0].id;
    await db.exec(`create function pg_temp.reject_link() returns trigger language plpgsql as $body$
      begin return null; end $body$; set local role authenticated`);
    const activity=(await db.query<{id:string;site_or_well:string;location_id:string}>(`insert into daily_activities
      (organization_id,logged_by,activity_type,activity_date,location_id,site_or_well,status)
      values ($1,$2,'flushing','${day}',$3,'Old site name','submitted') returning id,site_or_well,location_id`,[orgId,adminId,site])).rows[0];
    assert.equal(activity.site_or_well,'BAR Well 1');
    assert.equal(activity.location_id,site);
    const link=async (day:string,location=site)=>(await db.query<{ok:boolean}>(
      "select complete_matched_pm($1,$2,$3,$4,'FLUSH','flushing',array[$5]::uuid[],'Test') as ok",
      [task,activity.id,location,day,opId])).rows[0].ok;
    assert.equal(await link(nextWeek),false);
    assert.equal(await link(day,opId),false);
    await db.exec(`savepoint blocked_link;
      reset role;
      create trigger reject_link before update of pm_task_id on daily_activities
        for each row execute function pg_temp.reject_link();
      set local role authenticated`);
    await assert.rejects(link(day), /PM link could not be saved/);
    await db.exec('rollback to blocked_link');
    assert.equal(await link(day),true);
    assert.equal(await link(day),false);
    const rows=await db.query('select t.status,a.pm_task_id from daily_activities a join pm_tasks t on t.id=a.pm_task_id where a.id=$1',[activity.id]);
    assert.deepEqual(rows.rows,[{status:'done',pm_task_id:task}]);
  });
}
