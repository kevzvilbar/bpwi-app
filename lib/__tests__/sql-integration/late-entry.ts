import { computeBackwashVolume, type BackwashVolumeMode } from '../../backwash-volume.ts';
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
    await rejects(() => add(adminId, -1), /future/);
    await rejects(() => db.query(`
      select correct_activity_time($1, ${day(2)}, null, now(), 'wrong date')`, [own]), /activity date in Manila/);
    const draft = await db.query<{ id: string }>(`
      insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, activity_date, completed_at, status)
      values ($1,$2,'facility_outage','Plant',${day(2)},now(),'draft') returning id`, [orgId, adminId]);
    await rejects(() => db.query("update daily_activities set status='submitted' where id=$1", [draft.rows[0].id]),
      /activity date in Manila/);
    const modes: BackwashVolumeMode[] = ['bucket_test', 'flow_rate', 'orifice', 'metered'];
    for (const mode of modes) {
      const details = {
        backwashVolumeMode: mode, backwashDurationMin: 10, backwashVolumeM3: 7,
        backwashContainerLiters: 50, backwashFillSeconds: 5,
        backwashFlowRate: 30, backwashFlowUnit: 'm3h',
        backwashPipeDiameterMm: 50, backwashOrificePressurePsi: 10, backwashDischargeCoeff: 0.6,
      };
      const { rows: [log] } = await db.query<{ id: string }>(`
        insert into daily_activities (organization_id, logged_by, activity_type, site_or_well, activity_date, status, details)
        values ($1,$2,'backwash','Plant',${day(1)},'submitted',$3) returning id`, [orgId, adminId, JSON.stringify(details)]);
      await rejects(() => correct(log.id, 'missing start'), /backwash start/);
      await db.query(`select correct_activity_time($1, ${day(1)},
        (${day(1)} + time '00:05') at time zone 'Asia/Manila' - interval '20 minutes',
        (${day(1)} + time '00:05') at time zone 'Asia/Manila', 'Overnight wash')`, [log.id]);
      const expected = computeBackwashVolume({
        mode, durationMin: 20, containerLiters: 50, fillSeconds: 5, flowRate: 30, flowUnit: 'm3h',
        pipeDiameterMm: 50, orificePressurePsi: 10, dischargeCoeff: 0.6, meterBefore: 10, meterAfter: 17,
      });
      const result = await db.query(`select details->'backwashDurationMin' as duration, details->'backwashVolumeM3' as volume
        from daily_activities where id=$1`, [log.id]);
      assert.deepEqual(result.rows, [{ duration: 20, volume: expected.volumeM3 }], mode);
    }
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
