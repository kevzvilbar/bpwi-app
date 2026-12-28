import assert from 'node:assert/strict';
import { setAuthUid, runInRollbackWithMigrations, type SqlIntegrationContext } from './context.ts';

export async function checkLateEntry({ db, orgId, adminId, assignedUserId }: SqlIntegrationContext) {
  await runInRollbackWithMigrations(db, async () => {
    const as = async (uid: string) => {
      await db.exec('reset role');
      await setAuthUid(db, uid);
      await db.exec('set local role authenticated');
    };
    const day = (ago: number) => `((now() at time zone 'Asia/Manila')::date - ${ago})`;
    const add = async (uid: string, ago: number) => (await db.query<{ id: string }>(`
      insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, activity_date, status)
      values ($1,$2,'other','Plant',${day(ago)},'submitted') returning id`, [orgId, uid])).rows[0].id;
    const rejects = async (run: () => Promise<unknown>, message: RegExp) => {
      await db.exec('savepoint late');
      await assert.rejects(run(), message);
      await db.exec('rollback to late');
    };
    const correct = (id: string, reason: string, completed = "now() - interval '1 day'") => db.query(`
      select correct_activity_time($1, ((${completed}) at time zone 'Asia/Manila')::date, null, ${completed}, $2)`, [id, reason]);

    await as(assignedUserId);
    const own = await add(assignedUserId, 3);
    await rejects(() => add(assignedUserId, 4), /last 3 days/);
    await rejects(() => correct(own, 'wrong day'), /Only admins/);

    await as(adminId);
    await add(adminId, 30);
    await rejects(() => correct(own, '  '), /reason/);
    await rejects(() => correct(own, 'typo', "now() + interval '2 hours'"), /future/);
    await correct(own, 'Plant stopped the night before');
    const kept = await db.query(`select revision_no, correction_reason, previous_activity_date = ${day(3)} as old_date
      from daily_activity_revisions where activity_id=$1`, [own]);
    assert.deepEqual(kept.rows, [{ revision_no: 1, correction_reason: 'Plant stopped the night before', old_date: true }]);

    await db.query("update daily_activities set status='verified' where id=$1", [own]);
    await rejects(() => correct(own, 'too late'), /Verified/);
    await db.exec('reset role');
  });
}
