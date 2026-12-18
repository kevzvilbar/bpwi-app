import assert from 'node:assert/strict';
import { setAuthUid, runInRollbackWithMigrations, type SqlIntegrationContext } from './context.ts';

export async function checkShiftHistory(ctx: SqlIntegrationContext) {
  const { db, orgId, adminId, assignedUserId, viewerUserId } = ctx;
  await runInRollbackWithMigrations(db, async () => {
    const org2Id = (await db.query<{ id: string }>("insert into organizations(name) values ('Shift history test') returning id")).rows[0].id;
    await setAuthUid(db, adminId);
    await db.query(`
      insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, details,
        activity_date, completed_at, is_sample, status)
      select org, $2, kind, site, payload::jsonb, (now() at time zone 'Asia/Manila')::date - age,
        now() - age * interval '1 day', sample, state
      from (values
        ($1::uuid,'backwash','Pavia Plant','{"filterUnits":["MMF 3","MMF 4"]}',2,false,'submitted'),
        ($1,'backwash','Pavia Plant','{"filterUnit":"MMF-4"}',1,false,'submitted'),
        ($1,'backwash','Pavia Plant','{"filterUnit":"MMF 3"}',0,true,'submitted'),
        ($1,'backwash','Pavia Plant','{"filterUnit":"MMF 3"}',0,false,'draft'),
        ($1,'backwash','Wakeboard Plant','{"filterUnit":"MMF 3"}',0,false,'submitted'),
        ($3,'backwash','Pavia Plant','{"filterUnit":"MMF 3"}',0,false,'submitted'),
        ($1,'bag_filter_replacement','Pavia Plant','{"micronRating":"5","washedCount":1,"housings":["BF12"]}',2,false,'submitted'),
        ($1,'bag_filter_replacement','Pavia Plant','{"micronRating":"5","washedReturnedCount":1,"housings":["BF12"]}',1,false,'submitted')
      ) t(org,kind,site,payload,age,sample,state)
    `, [orgId, adminId, org2Id]);
    await setAuthUid(db, assignedUserId);
    await db.exec('set local role authenticated');
    const rows = await db.query<{ unit_name: string; days: number }>(`
      select unit_name, (now() at time zone 'Asia/Manila')::date - log_date as days
      from pavia_shift_history() where unit_name in ('MMF 3','MMF 4','BF12') order by unit_name
    `);
    assert.deepEqual(rows.rows, [
      { unit_name: 'BF12', days: 2 }, { unit_name: 'MMF 3', days: 2 }, { unit_name: 'MMF 4', days: 1 },
    ]);
    await setAuthUid(db, viewerUserId);
    assert.equal((await db.query('select * from pavia_shift_history()')).rows.length, 0);
  });
}
