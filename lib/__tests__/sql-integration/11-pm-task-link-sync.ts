import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, setAuthUid, type SqlIntegrationContext } from './context.ts';

/** 091: schedulers and department heads can sync daily_activities.pm_task_id within their org only. */
export async function runPmTaskLinkSyncGuard(ctx: SqlIntegrationContext) {
  const { db, runAs, assertBlockedSql, orgId, opId, assignedUserId, schedUserId, mgr1Id, manilaTodaySql } = ctx;
  await setAuthUid(db, null);

  // Earlier test 14 re-runs 086 for idempotency (redefining guard_dept_head_real_log_changes); re-apply 091 idempotently.
  const sql91 = fs.readFileSync(path.join(MIGRATIONS_DIR, '091_allow_pm_task_link_sync.sql'), 'utf8');
  await db.exec(sql91);
  await db.exec(sql91);

  const foreignOrgId = (
    await db.query<{ id: string }>(`insert into organizations (name) values ('Foreign Org 091') returning id`)
  ).rows[0].id;

  const pm17 = (
    await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, title, activity_type, locations, scheduled_date, status, assigned_operator_ids)
       values ($1, 'Genset Monitoring', 'GENSET', array['Pavia Plant'], $3::date, 'planned', array[$2::uuid])
       returning id`,
      [orgId, opId, manilaTodaySql],
    )
  ).rows[0].id;

  const pm24 = (
    await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, title, activity_type, locations, scheduled_date, status, assigned_operator_ids)
       values ($1, 'Genset Monitoring', 'GENSET', array['Pavia Plant'], $3::date + 7, 'done', array[$2::uuid])
       returning id`,
      [orgId, opId, manilaTodaySql],
    )
  ).rows[0].id;

  const foreignPm = (
    await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, title, activity_type, locations, scheduled_date, status)
       values ($1, 'Foreign Genset', 'GENSET', array['Other Plant'], $2::date, 'planned')
       returning id`,
      [foreignOrgId, manilaTodaySql],
    )
  ).rows[0].id;

  const actId = (
    await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, activity_date, activity_type, site_or_well, logged_by, lead_operator_id, pm_task_id, status, notes, is_sample)
       values ($1, $5::date, 'genset_monitoring', 'Pavia Plant', $2, $3, $4, 'verified', 'Initial genset log', false)
       returning id`,
      [orgId, assignedUserId, opId, pm24, manilaTodaySql],
    )
  ).rows[0].id;

  // Scheduler can relink a real verified activity from the wrong-day PM (pm24) to the right-day PM (pm17).
  await runAs(
    schedUserId,
    async () => {
      await db.query(`update daily_activities set pm_task_id = $1 where id = $2 and pm_task_id = $3`, [pm17, actId, pm24]);
    },
    true,
  );
  const afterSched = await db.query<{ pm_task_id: string | null }>(`select pm_task_id from daily_activities where id = $1`, [actId]);
  assert.equal(afterSched.rows[0].pm_task_id, pm17, 'scheduler must be able to relink pm_task_id within org');

  // Manager (department head) can also update pm_task_id within org.
  await runAs(
    mgr1Id,
    async () => {
      await db.query(`update daily_activities set pm_task_id = null where id = $1`, [actId]);
      await db.query(`update daily_activities set pm_task_id = $1 where id = $2`, [pm17, actId]);
    },
    true,
  );
  const afterMgr = await db.query<{ pm_task_id: string | null }>(`select pm_task_id from daily_activities where id = $1`, [actId]);
  assert.equal(afterMgr.rows[0].pm_task_id, pm17, 'manager must be able to link pm_task_id within org');

  // Cross-org pm_task_id links must be rejected for both scheduler and manager.
  await assert.rejects(
    () => runAs(schedUserId, () => db.query(`update daily_activities set pm_task_id = $1 where id = $2`, [foreignPm, actId])),
    /outside your organization/i,
    'scheduler cross-org pm_task_id link must be rejected',
  );
  await assert.rejects(
    () => runAs(mgr1Id, () => db.query(`update daily_activities set pm_task_id = $1 where id = $2`, [foreignPm, actId])),
    /outside your organization/i,
    'manager cross-org pm_task_id link must be rejected',
  );

  // Non-allowlisted fields (e.g. notes) remain strictly blocked for scheduler and manager.
  await assertBlockedSql(
    schedUserId,
    `update daily_activities set pm_task_id = $1, notes = 'tampered' where id = $2`,
    [pm24, actId],
    'scheduler editing notes alongside pm_task_id',
  );
  await assertBlockedSql(
    mgr1Id,
    `update daily_activities set pm_task_id = $1, notes = 'tampered' where id = $2`,
    [pm24, actId],
    'manager editing notes alongside pm_task_id',
  );
}
