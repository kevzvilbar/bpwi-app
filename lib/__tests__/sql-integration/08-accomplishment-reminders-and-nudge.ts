import assert from 'node:assert/strict';
import { recentDate, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function runAccomplishmentRemindersAndNudge(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, opId, subUserId, assignedUserId, subOpId, viewerUserId } = ctx;

  // Ensure a deterministic Day shift (07:00-15:00) and Night shift (23:00-07:00) exist in shift_types
  await setAuthUid(db, null);
  const dayShiftId = (
    await db.query<{ id: string }>(
      `insert into shift_types (organization_id, code, description, start_time, end_time, duration_hours, is_off)
       values ($1, 'D078', 'Day 078', '07:00', '15:00', 8, false)
       returning id`,
      [orgId],
    )
  ).rows[0].id;
  const nightShiftId = (
    await db.query<{ id: string }>(
      `insert into shift_types (organization_id, code, description, start_time, end_time, duration_hours, is_off)
       values ($1, 'N078', 'Night 078', '23:00', '07:00', 8, false)
       returning id`,
      [orgId],
    )
  ).rows[0].id;

  const testDate = recentDate(0);
  // Assign subOpId (subUserId) to Day 07:00-15:00, and opId (assignedUserId) to Night 23:00-07:00
  await db.query(
    `insert into schedule_assignments (organization_id, operator_id, schedule_date, shift_type_id)
     values ($1, $2, $3, $4), ($1, $5, $3, $6)
     on conflict (operator_id, schedule_date) do update set shift_type_id = excluded.shift_type_id`,
    [orgId, subOpId, testDate, dayShiftId, opId, nightShiftId],
  );

  // Real activity where subUserId is Logger and subOpId is Lead; assignedUserId (opId) is ONLY crew (not Lead/Logger!)
  const realActId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, crew_operator_ids,
             activity_type, activity_date, site_or_well, details, is_sample
           ) values ($1, $2, $3, array[$4]::uuid[], 'pump_monitoring', $5, 'Pavia Plant', '{}'::jsonb, false)
           returning id`,
          [orgId, subUserId, subOpId, opId, testDate],
        ),
      true,
    )
  ).rows[0].id;

  // Sample-only activity logged by mgr1Id (must NEVER trigger a reminder)
  const sampleActId = (
    await runAs(
      mgr1Id,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample
           ) values ($1, $2, 'pump_monitoring', $3, 'Pavia Plant', '{}'::jsonb, true)
           returning id`,
          [orgId, mgr1Id, testDate],
        ),
      true,
    )
  ).rows[0].id;

  // 78a: Non-admin user cannot invoke org-wide generate_accomplishment_reminders(null, ...)
  await assert.rejects(
    runAs(subUserId, () => db.query(`select generate_accomplishment_reminders(null, $1::timestamptz)`, [`${recentDate(0)}T17:00:00+08:00`])),
    /Only admins or server cron/i,
  );
  // Non-admin user cannot target another user's reminders
  await assert.rejects(
    runAs(subUserId, () => db.query(`select generate_accomplishment_reminders($1, $2::timestamptz)`, [assignedUserId, `${recentDate(0)}T17:00:00+08:00`])),
    /only sync their own/i,
  );

  // 78b: Before 90-minute grace (16:29 Manila for 15:00 shift end) -> 0 reminders created
  await setAuthUid(db, null);
  const beforeGrace = (
    await db.query<{ cnt: number }>(
      `select generate_accomplishment_reminders(null, '${recentDate(0)}T16:29:00+08:00'::timestamptz) as cnt`,
    )
  ).rows[0].cnt;
  assert.equal(beforeGrace, 0, 'must NOT remind before 90-minute post-shift grace elapses');

  // 78c: At 16:30 Manila (exact 90m after 15:00 end) -> ONLY subUserId gets a reminder (not crew-only assignedUserId, not sample-only mgr1Id)
  const atGrace = (
    await db.query<{ cnt: number }>(
      `select generate_accomplishment_reminders(null, '${recentDate(0)}T16:30:00+08:00'::timestamptz) as cnt`,
    )
  ).rows[0].cnt;
  assert.equal(atGrace, 1, 'exactly 1 reminder should fire for Lead/Logger subUserId after 90m grace');

  const notifsAfterGrace = (
    await db.query<{ user_id: string; kind: string; title: string; href: string; is_read: boolean; dedupe_key: string }>(
      `select user_id, kind, title, href, is_read, dedupe_key
       from notifications
       where kind = 'report_reminder' and dedupe_key like $1`,
      [`acc_reminder:${testDate}:%`],
    )
  ).rows;
  assert.equal(notifsAfterGrace.length, 1);
  assert.equal(notifsAfterGrace[0].user_id, subUserId);
  assert.equal(notifsAfterGrace[0].title, 'Accomplishment Report Missing');
  assert.equal(notifsAfterGrace[0].href, `/reports?tab=my&date=${testDate}&shift=${dayShiftId}`);
  assert.equal(notifsAfterGrace[0].is_read, false);

  // 78d: Repeating generate_accomplishment_reminders is strictly deduplicated (0 new rows)
  const repeatGrace = (
    await db.query<{ cnt: number }>(
      `select generate_accomplishment_reminders(null, '${recentDate(0)}T18:00:00+08:00'::timestamptz) as cnt`,
    )
  ).rows[0].cnt;
  assert.equal(repeatGrace, 0, 'duplicate automatic reminders must be suppressed by dedupe_key unique index');

  // 78e: Overnight shift (23:00-07:00) for assignedUserId: real log as Lead -> no reminder at 08:29 next morning, fires at 08:30 next morning
  const nightActId = (
    await runAs(
      assignedUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, activity_type, activity_date, site_or_well, details, is_sample
           ) values ($1, $2, $3, 'pump_monitoring', $4, 'Pavia Plant', '{}'::jsonb, false)
           returning id`,
          [orgId, assignedUserId, opId, testDate],
        ),
      true,
    )
  ).rows[0].id;
  await setAuthUid(db, null);
  const nightBefore = (
    await db.query<{ cnt: number }>(
      `select generate_accomplishment_reminders($1, '${recentDate(1)}T08:29:00+08:00'::timestamptz) as cnt`,
      [assignedUserId],
    )
  ).rows[0].cnt;
  assert.equal(nightBefore, 0, 'overnight shift ending 07:00 next day must not remind at 08:29');

  const nightAt = (
    await db.query<{ cnt: number }>(
      `select generate_accomplishment_reminders($1, '${recentDate(1)}T08:30:00+08:00'::timestamptz) as cnt`,
      [assignedUserId],
    )
  ).rows[0].cnt;
  assert.equal(nightAt, 1, 'overnight shift ending 07:00 next day must remind at 08:30 (+90m)');

  // 78f: Supervisor manual nudge RPC — blocks operator/viewer, sends nudge, enforces 4h cooldown
  await assert.rejects(
    runAs(subUserId, () => db.query(`select send_accomplishment_nudge($1, $2::date, $3, null)`, [assignedUserId, testDate, nightShiftId])),
    /Only supervisors or admins/i,
  );
  await assert.rejects(
    runAs(viewerUserId, () => db.query(`select send_accomplishment_nudge($1, $2::date, $3, null)`, [subUserId, testDate, dayShiftId])),
    /Only supervisors or admins/i,
  );

  const nudgeOk = (
    await runAs(
      mgr1Id,
      () =>
        db.query<{ res: { ok: boolean; sent_at?: string } }>(
          `select send_accomplishment_nudge($1, $2::date, $3, 'Please send your Dec 10 report') as res`,
          [subUserId, testDate, dayShiftId],
        ),
      true,
    )
  ).rows[0].res;
  assert.equal(nudgeOk.ok, true, 'supervisor nudge should succeed for missing report');

  const nudgeCooldown = (
    await runAs(
      mgr1Id,
      () =>
        db.query<{ res: { ok: boolean; reason?: string } }>(
          `select send_accomplishment_nudge($1, $2::date, $3, null) as res`,
          [subUserId, testDate, dayShiftId],
        ),
      true,
    )
  ).rows[0].res;
  assert.equal(nudgeCooldown.ok, false);
  assert.equal(nudgeCooldown.reason, 'cooldown', 'repeat nudge within 4 hours must return cooldown');

  // 78g: Submitting the accomplishment report deep-links the head notification AND auto-marks unread reminders/nudges read
  const reportId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into accomplishment_reports (
             organization_id, report_date, shift_type_id, operator_id, submitted_by,
             assigned_head_id, prepared_by_name, status, entries, is_sample
           ) values (
             $1, $2, $3, $4, $5, $6, 'Substitute Op', 'submitted',
             '[{"time":"08:00","task":"Pump check","remarks":"OK"}]'::jsonb, false
           ) returning id`,
          [orgId, testDate, dayShiftId, subOpId, subUserId, mgr1Id],
        ),
      true,
    )
  ).rows[0].id;

  await setAuthUid(db, null);
  const headNotif = (
    await db.query<{ href: string }>(
      `select href from notifications where user_id = $1 and kind = 'report_submitted' order by created_at desc limit 1`,
      [mgr1Id],
    )
  ).rows[0];
  assert.equal(headNotif.href, `/reports?tab=inbox&report=${reportId}`, 'head submit notification must deep-link to exact report ID');

  const unreadRemindersAfterSubmit = (
    await db.query<{ c: string }>(
      `select count(*)::text as c
       from notifications
       where user_id = $1
         and kind in ('report_reminder', 'report_reminder_nudge')
         and is_read = false
         and (dedupe_key like $2 or dedupe_key like $3)`,
      [subUserId, `acc_reminder:${testDate}:%`, `acc_nudge:${testDate}:%`],
    )
  ).rows[0].c;
  assert.equal(Number(unreadRemindersAfterSubmit), 0, 'submitting report must auto-mark unread reminders and nudges as read');

  // Manual nudge on already-submitted report returns already_submitted
  const nudgeAlready = (
    await runAs(
      adminId,
      () =>
        db.query<{ res: { ok: boolean; reason?: string } }>(
          `select send_accomplishment_nudge($1, $2::date, $3, null) as res`,
          [subUserId, testDate, dayShiftId],
        ),
      true,
    )
  ).rows[0].res;
  assert.equal(nudgeAlready.ok, false);
  assert.equal(nudgeAlready.reason, 'already_submitted');

  // Cleanup 078 test records before 079 shift-window scenarios
  await setAuthUid(db, null);
  await db.query(`delete from accomplishment_reports where id = $1`, [reportId]);
  await db.query(`delete from daily_activities where id in ($1, $2, $3)`, [realActId, sampleActId, nightActId]);
  await db.query(`delete from schedule_assignments where organization_id = $1 and schedule_date = $2 and operator_id in ($3, $4)`, [
    orgId,
    testDate,
    subOpId,
    opId,
  ]);
  await db.query(`delete from shift_types where id in ($1, $2)`, [dayShiftId, nightShiftId]);
  await db.query(
    `delete from notifications
     where kind in ('report_reminder', 'report_reminder_nudge', 'report_submitted')
       and (dedupe_key like $1 or dedupe_key like $2 or href like $3)`,
    [`acc_reminder:${testDate}:%`, `acc_nudge:${testDate}:%`, `%${reportId}%`],
  );

  // 79a–79c: Shift-window attribution in generate_accomplishment_reminders() (migration 079)
  const eveShiftId = (
    await db.query<{ id: string }>(
      `insert into shift_types (organization_id, code, description, start_time, end_time, duration_hours, is_off)
       values ($1, 'E079', '4PM-12MN', '16:00', '00:00', 8, false)
       returning id`,
      [orgId],
    )
  ).rows[0].id;
  const midShiftId = (
    await db.query<{ id: string }>(
      `insert into shift_types (organization_id, code, description, start_time, end_time, duration_hours, is_off)
       values ($1, 'M079', '12MN-8AM', '00:00', '08:00', 8, false)
       returning id`,
      [orgId],
    )
  ).rows[0].id;
  const offShiftId = (
    await db.query<{ id: string }>(
      `insert into shift_types (organization_id, code, description, start_time, end_time, duration_hours, is_off)
       values ($1, 'R079', 'Rest Day 079', null, null, 0, true)
       returning id`,
      [orgId],
    )
  ).rows[0].id;

  const tueDate = recentDate(-2);
  const wedDate = recentDate(-1);
  // subOpId: Tue 16:00-00:00, Wed Rest Day. opId: Tue Rest Day, Wed 00:00-08:00.
  await db.query(
    `insert into schedule_assignments (organization_id, operator_id, schedule_date, shift_type_id)
     values
       ($1, $2, $3, $4),
       ($1, $2, $5, $6),
       ($1, $7, $3, $6),
       ($1, $7, $5, $8)
     on conflict (operator_id, schedule_date) do update set shift_type_id = excluded.shift_type_id`,
    [orgId, subOpId, tueDate, eveShiftId, wedDate, offShiftId, opId, midShiftId],
  );

  // 79a: subOpId logs past midnight at 00:35 AM and extended OT at 02:15 AM on Wed Rest Day (activity_date = Wed),
  // plus a 5-hour OT log at 05:00 AM claimed via entries[].source_activity_id in Tue's submitted report.
  const pastMidActId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, activity_type, activity_date, started_at, site_or_well, details, is_sample
           ) values ($1, $2, $3, 'pump_monitoring', $4, '${recentDate(-1)}T00:35:00+08:00'::timestamptz, 'Pavia Plant', '{}'::jsonb, false)
           returning id`,
          [orgId, subUserId, subOpId, wedDate],
        ),
      true,
    )
  ).rows[0].id;

  const extendedOtActId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, activity_type, activity_date, started_at, site_or_well, details, is_sample
           ) values ($1, $2, $3, 'pump_monitoring', $4, '${recentDate(-1)}T02:15:00+08:00'::timestamptz, 'Pavia Plant', '{}'::jsonb, false)
           returning id`,
          [orgId, subUserId, subOpId, wedDate],
        ),
      true,
    )
  ).rows[0].id;

  const claimedOtActId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, activity_type, activity_date, started_at, site_or_well, details, is_sample
           ) values ($1, $2, $3, 'pump_monitoring', $4, '${recentDate(-1)}T05:00:00+08:00'::timestamptz, 'Pavia Plant', '{}'::jsonb, false)
           returning id`,
          [orgId, subUserId, subOpId, wedDate],
        ),
      true,
    )
  ).rows[0].id;

  // subOpId submits Tue's accomplishment report (claiming claimedOtActId in entries)
  const tueReportId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into accomplishment_reports (
             organization_id, report_date, shift_type_id, operator_id, submitted_by,
             assigned_head_id, prepared_by_name, status, entries, is_sample
           ) values (
             $1, $2, $3, $4, $5, $6, 'Substitute Op', 'submitted',
             jsonb_build_array(jsonb_build_object('time', '05:00', 'task', 'Extended OT wrap', 'source_activity_id', $7::text)),
             false
           ) returning id`,
          [orgId, tueDate, eveShiftId, subOpId, subUserId, mgr1Id, claimedOtActId],
        ),
      true,
    )
  ).rows[0].id;

  // 79b: opId logs 45m early at 23:15 on Tue Rest Day before Wed 00:00-08:00 shift, and submits Wed's report
  const earlyInActId = (
    await runAs(
      assignedUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, activity_type, activity_date, started_at, site_or_well, details, is_sample
           ) values ($1, $2, $3, 'pump_monitoring', $4, '${recentDate(-2)}T23:15:00+08:00'::timestamptz, 'Pavia Plant', '{}'::jsonb, false)
           returning id`,
          [orgId, assignedUserId, opId, tueDate],
        ),
      true,
    )
  ).rows[0].id;

  const wedReportId = (
    await runAs(
      assignedUserId,
      () =>
        db.query<{ id: string }>(
          `insert into accomplishment_reports (
             organization_id, report_date, shift_type_id, operator_id, submitted_by,
             assigned_head_id, prepared_by_name, status, entries, is_sample
           ) values (
             $1, $2, $3, $4, $5, $6, 'Assigned Op', 'submitted',
             '[{"time":"23:15","task":"Early handover check"}]'::jsonb,
             false
           ) returning id`,
          [orgId, wedDate, midShiftId, opId, assignedUserId, mgr1Id],
        ),
      true,
    )
  ).rows[0].id;

  // Neither operator should receive a false Rest Day reminder on Thu morning (Thu 10:00 Manila)
  await setAuthUid(db, null);
  const subRestReminders = (
    await db.query<{ cnt: number }>(
      `select generate_accomplishment_reminders($1, '${recentDate(0)}T10:00:00+08:00'::timestamptz) as cnt`,
      [subUserId],
    )
  ).rows[0].cnt;
  assert.equal(
    subRestReminders,
    0,
    'past-midnight, Rest Day spillover, and source_activity_id-claimed logs must NOT trigger a false Rest Day reminder',
  );

  const opEarlyReminders = (
    await db.query<{ cnt: number }>(
      `select generate_accomplishment_reminders($1, '${recentDate(0)}T10:00:00+08:00'::timestamptz) as cnt`,
      [assignedUserId],
    )
  ).rows[0].cnt;
  assert.equal(
    opEarlyReminders,
    0,
    '1-hour early-in log before midnight shift must attribute to Wed and NOT trigger a false Tue Rest Day reminder',
  );

  // Cleanup 079 test records
  await db.query(`delete from accomplishment_reports where id in ($1, $2)`, [tueReportId, wedReportId]);
  await db.query(`delete from daily_activities where id in ($1, $2, $3, $4)`, [
    pastMidActId,
    extendedOtActId,
    claimedOtActId,
    earlyInActId,
  ]);
  await db.query(
    `delete from schedule_assignments where organization_id = $1 and schedule_date in ($2, $3) and operator_id in ($4, $5)`,
    [orgId, tueDate, wedDate, subOpId, opId],
  );
  await db.query(`delete from shift_types where id in ($1, $2, $3)`, [eveShiftId, midShiftId, offShiftId]);
  await db.query(
    `delete from notifications
     where kind in ('report_reminder', 'report_submitted')
       and (href like $1 or href like $2 or dedupe_key like $3 or dedupe_key like $4)`,
    [`%${tueReportId}%`, `%${wedReportId}%`, `acc_reminder:${tueDate}:%`, `acc_reminder:${wedDate}:%`],
  );
}
