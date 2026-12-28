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

    // 107: the same old log can be held, and only an admin can turn it into a record.
    const held = '00000000-0000-4000-8000-000000000107';
    await db.query(`insert into late_log_requests (id, organization_id, submitted_by, payload)
      values ($1,$2,$3, jsonb_build_object('activity_type','other','site_or_well','Plant',
        'activity_date', ${day(5)}, 'status','verified', 'logged_by',$4::text, 'prepared_signature_data','forged'))`,
      [held, orgId, assignedUserId, adminId]);
    await rejects(() => db.query('select decide_late_log($1, true)', [held]), /Only admins/);
    await as(adminId);
    await db.query('select decide_late_log($1, true)', [held]);
    const saved = await db.query(`select status, logged_by, prepared_signature_data as sig,
      activity_date = ${day(5)} as dated from daily_activities where id=$1`, [held]);
    assert.deepEqual(saved.rows, [{ status: 'submitted', logged_by: assignedUserId, sig: null, dated: true }]);
    await rejects(() => db.query('select decide_late_log($1, true)', [held]), /no longer waiting/);
    await as(assignedUserId);
    await rejects(() => correct(own, 'wrong day'), /Only admins/);

    await as(adminId);
    const event = (kind: string, hours: number, site = 'Test Station', shutdownActivityId?: string) => db.query(`
      insert into daily_activities (organization_id,logged_by,activity_type,site_or_well,activity_date,completed_at,status,details)
      select $1,$2,'facility_outage',$3,(t at time zone 'Asia/Manila')::date,t,'submitted',$4::jsonb
      from (select now() - $5 * interval '1 hour' as t) times`,
      [orgId, adminId, site, JSON.stringify({ outageEvent: kind, outageCause: 'other', outageCauseOther: 'private', shutdownActivityId }), hours]);
    await event('shutdown', 7);
    await rejects(() => event('shutdown', 6, ' test   STATION '), /shutdown already/);
    await rejects(() => event('shutdown', 8), /shutdown already/);
    await as(assignedUserId);
    const status = await db.query(`select state, cause from facility_status_at(${day(0)}) where site='Test Station'`);
    assert.deepEqual(status.rows, [{ state: 'shutdown', cause: '' }]);
    await as(adminId);
    const down = await db.query<{id:string}>(`select "activityId" as id from facility_status_at(${day(0)}) where site='Test Station'`);
    await event('restoration', 5, 'Test Station', down.rows[0].id);
    await rejects(() => event('restoration', 4, 'Test Station', down.rows[0].id), /no longer active/);
    await event('shutdown', 4);
    const repair = await db.query<{id:string}>(`
      insert into daily_activities (organization_id,logged_by,activity_type,site_or_well,activity_date,status,details)
      values ($1,$2,'equipment_repair','Test Station',${day(4)},'submitted','{"workOngoing":true}') returning id`, [orgId, adminId]);
    const repairId = repair.rows[0].id;
    const needsDispatch = async () => (await db.query('select id from work_needing_follow_up() where id=$1', [repairId])).rows.length;
    assert.equal(await needsDispatch(), 1);
    await db.query(`insert into job_orders (organization_id,jo_number,title,created_by,source_activity_id)
      values ($1,'AUTO','Replace coupling',$2,$3)`, [orgId,adminId,repairId]);
    assert.equal(await needsDispatch(), 0);
    await db.query("update job_orders set status='cancelled' where source_activity_id=$1", [repairId]);
    assert.equal(await needsDispatch(), 1);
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
