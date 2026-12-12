import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, VALID_PNG_SIG, VALID_WEBP_SIG, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function runNwrbAndDesludging(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, subUserId, manilaTodaySql } = ctx;
  const validPngSig = VALID_PNG_SIG;
  const validWebpSig = VALID_WEBP_SIG;
  // 27i. Migration 061: NWRB Water Extraction reporting, source seeding, server-bound signatures & activity sync
  const sql61 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '061_nwrb_water_extraction.sql'),
    'utf8',
  );
  await setAuthUid(db, null);
  await db.exec(sql61);

  const paviaSrcRes = await db.query<{
    id: string;
    source_name: string;
    source_kind: string;
    pavia_meter_column: string | null;
  }>(
    `select id, source_name, source_kind, pavia_meter_column
       from nwrb_sources
      where organization_id = $1
        and lower(btrim(source_name)) = 'pavia plant'`,
    [orgId],
  );
  assert.equal(paviaSrcRes.rows.length, 1);
  assert.equal(paviaSrcRes.rows[0].source_kind, 'surfacewater');
  assert.equal(paviaSrcRes.rows[0].pavia_meter_column, 'intake_raw_m3');

  const well4SrcRes = await db.query<{ id: string; source_kind: string }>(
    `select id, source_kind
       from nwrb_sources
      where organization_id = $1
        and lower(btrim(source_name)) = 'bar well 1'`,
    [orgId],
  );
  assert.equal(well4SrcRes.rows.length, 1);
  assert.equal(well4SrcRes.rows[0].source_kind, 'groundwater');
  const well4SourceId = well4SrcRes.rows[0].id;

  // Non-manager cannot call seed_nwrb_sources_from_locations
  await assert.rejects(
    () => runAs(subUserId, () => db.query(`select seed_nwrb_sources_from_locations($1)`, [orgId])),
    /Only organization managers or admins/i,
  );
  const mgrSeedRes = await runAs(
    mgr1Id,
    () => db.query<{ cnt: number }>(`select seed_nwrb_sources_from_locations($1) as cnt`, [orgId]),
    true,
  );
  assert.equal(mgrSeedRes.rows[0].cnt, 0);

  // RLS: operator cannot mutate permittee, sources, or quarterly submissions
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into nwrb_permittee_profile (organization_id, permittee_name)
           values ($1, 'Unauthorized Inc.')
           on conflict (organization_id) do update set permittee_name = 'Unauthorized Inc.'`,
          [orgId],
        ),
      ),
    /42501|row-level security/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into nwrb_sources (organization_id, source_name, source_kind)
           values ($1, 'Rogue Well', 'groundwater')`,
          [orgId],
        ),
      ),
    /42501|row-level security/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into nwrb_quarterly_submissions (
             organization_id, source_id, report_year, period_key, period_start, period_end, status
           ) values ($1, $2, 2026, 'Q1', '2026-01-01', '2026-03-31', 'draft')`,
          [orgId, well4SourceId],
        ),
      ),
    /42501|row-level security/i,
  );

  // RLS: operator can insert & update monthly readings, but cannot delete
  const opReadingId = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into nwrb_monthly_readings (
             organization_id, source_id, reading_year, reading_month, initial_m3, final_m3, consumption_m3, data_source
           ) values ($1, $2, 2026, 5, null, null, 2995, 'manual')
           returning id`,
          [orgId, well4SourceId],
        )
      ).rows[0].id,
    true,
  );
  const opDeleteRes = await runAs(
    subUserId,
    () => db.query(`delete from nwrb_monthly_readings where id = $1`, [opReadingId]),
    true,
  );
  assert.equal(opDeleteRes.rowCount, 0, 'Operator must not be able to delete NWRB monthly readings');

  // Manager can manage permittee, sources, meter replacements, and quarterly submissions with server-bound signatures
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `insert into nwrb_permittee_profile (organization_id, permittee_name)
         values ($1, 'BALIBAGO WATERWORKS SYSTEM INC.')
         on conflict (organization_id) do update set permittee_name = 'BALIBAGO WATERWORKS SYSTEM INC.'`,
        [orgId],
      ),
    true,
  );
  await runAs(mgr1Id, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);

  const rep061Id = await runAs(
    mgr1Id,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into nwrb_meter_replacements (
             organization_id, source_id, date_replaced, old_serial_no, old_final_reading_m3, new_serial_no, new_initial_reading_m3
           ) values ($1, $2, '2026-06-15', 'OLD-01', 5120, 'NEW-02', 5)
           returning id`,
          [orgId, well4SourceId],
        )
      ).rows[0].id,
    true,
  );

  const sub061Id = await runAs(
    mgr1Id,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into nwrb_quarterly_submissions (
             organization_id, source_id, report_year, period_key, period_start, period_end,
             status, prepared_by_name, submitted_by_name,
             prepared_signature_data, submitted_signature_data, include_digital_signatures
           ) values (
             $1, $2, 2026, 'Q2', '2026-04-01', '2026-06-30',
             'submitted', 'ANDREA FAITH P. GALON', 'ENGR. HERNAN TALAVERA',
             $3, $3, true
           ) returning id`,
          [orgId, well4SourceId, validPngSig],
        )
      ).rows[0].id,
    true,
  );

  await setAuthUid(db, null);
  const storedSub061 = (
    await db.query<{
      prepared_signature_data: string | null;
      submitted_signature_data: string | null;
      prepared_by: string | null;
      submitted_by: string | null;
    }>(
      `select prepared_signature_data, submitted_signature_data, prepared_by, submitted_by
         from nwrb_quarterly_submissions
        where id = $1`,
      [sub061Id],
    )
  ).rows[0];
  assert.equal(storedSub061.prepared_signature_data, validWebpSig, 'NWRB prepared signature must bind to caller signature');
  assert.equal(storedSub061.submitted_signature_data, validWebpSig, 'NWRB submitted signature must bind to caller signature');
  assert.equal(storedSub061.prepared_by, mgr1Id);
  assert.equal(storedSub061.submitted_by, mgr1Id);

  // Prepared signature cannot be altered after status reaches 'submitted'
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(`update nwrb_quarterly_submissions set prepared_signature_data = null where id = $1`, [sub061Id]),
      ),
    /prepared signature cannot be modified after submission/i,
  );

  // Site validation + activity trigger auto-sync for `production_meter_reading`
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
           values ($1, $2, 'production_meter_reading', $3, 'LEG Tank 1', false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /requires a Well or Treatment Plant site/i,
  );

  const meterActId = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample
           ) values (
             $1, $2, 'production_meter_reading', $3, 'BAR Well 1',
             '{"initialReadingM3":1000,"finalReadingM3":2880,"directConsumptionM3":1880,"readingYear":2026,"readingMonth":7,"note":"Q3 month-1 check"}'::jsonb,
             false
           ) returning id`,
          [orgId, subUserId, manilaTodaySql],
        )
      ).rows[0].id,
    true,
  );

  await setAuthUid(db, null);
  const syncedReading = (
    await db.query<{
      initial_m3: string | null;
      final_m3: string | null;
      consumption_m3: string | null;
      data_source: string;
      activity_id: string | null;
    }>(
      `select initial_m3::text, final_m3::text, consumption_m3::text, data_source, activity_id
         from nwrb_monthly_readings
        where source_id = $1 and reading_year = 2026 and reading_month = 7`,
      [well4SourceId],
    )
  ).rows[0];
  assert.equal(Number(syncedReading.initial_m3), 1000);
  assert.equal(Number(syncedReading.final_m3), 2880);
  assert.equal(Number(syncedReading.consumption_m3), 1880);
  assert.equal(syncedReading.data_source, 'activity_log');
  assert.equal(syncedReading.activity_id, meterActId);

  // 27i-b. Migration 063: NWRB monthly reading integrity guard.
  // State here: well4 has a SUBMITTED Q2 (Apr-Jun) submission and a June 15 meter replacement.
  const readingRow = async (month: number) => {
    await setAuthUid(db, null);
    return (
      await db.query<{
        initial_m3: string | null;
        final_m3: string | null;
        consumption_m3: string | null;
        logged_by: string | null;
        verified_by: string | null;
        verified_at: string | null;
      }>(
        `select initial_m3::text, final_m3::text, consumption_m3::text, logged_by, verified_by, verified_at::text
           from nwrb_monthly_readings
          where source_id = $1 and reading_year = 2026 and reading_month = $2`,
        [well4SourceId, month],
      )
    ).rows[0];
  };

  // (a) An operator cannot forge verification, spoof logged_by, or store consumption that contradicts the dials.
  await runAs(
    subUserId,
    () =>
      db.query(
        `insert into nwrb_monthly_readings (
           organization_id, source_id, reading_year, reading_month, initial_m3, final_m3, consumption_m3,
           data_source, logged_by, verified_by, verified_at
         ) values ($1, $2, 2026, 8, 100, 160, 999, 'manual', $3, $4, now())`,
        [orgId, well4SourceId, mgr1Id, adminId],
      ),
    true,
  );
  const augInserted = await readingRow(8);
  assert.equal(augInserted.verified_by, null, 'client-supplied verified_by must be ignored on insert');
  assert.equal(augInserted.verified_at, null);
  assert.equal(augInserted.logged_by, subUserId, 'logged_by must be the caller');
  assert.equal(Number(augInserted.consumption_m3), 60, 'consumption must be derived from final - initial');

  // (b) A manager verifies: the stamp is the caller, not the value the client sent.
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update nwrb_monthly_readings set verified_by = $3, verified_at = '2000-01-01'
          where source_id = $1 and reading_year = 2026 and reading_month = $2`,
        [well4SourceId, 8, adminId],
      ),
    true,
  );
  const augVerified = await readingRow(8);
  assert.equal(augVerified.verified_by, mgr1Id);
  assert.ok(augVerified.verified_at && !augVerified.verified_at.startsWith('2000-01-01'));

  // (c) An operator cannot un-verify or re-stamp ...
  await runAs(
    subUserId,
    () =>
      db.query(
        `update nwrb_monthly_readings set verified_by = null, verified_at = null
          where source_id = $1 and reading_year = 2026 and reading_month = 8`,
        [well4SourceId],
      ),
    true,
  );
  assert.equal((await readingRow(8)).verified_by, mgr1Id);

  // ... and editing the values clears the verification and re-derives consumption.
  await runAs(
    subUserId,
    () =>
      db.query(
        `update nwrb_monthly_readings set final_m3 = 170
          where source_id = $1 and reading_year = 2026 and reading_month = 8`,
        [well4SourceId],
      ),
    true,
  );
  const augEdited = await readingRow(8);
  assert.equal(augEdited.verified_by, null, 'editing values must clear verification');
  assert.equal(Number(augEdited.consumption_m3), 70);

  // (d) A month with a meter replacement keeps the client's split total (October here).
  await setAuthUid(db, null);
  await db.query(
    `insert into nwrb_meter_replacements (organization_id, source_id, date_replaced)
     values ($1, $2, '2026-10-10')`,
    [orgId, well4SourceId],
  );
  await runAs(
    subUserId,
    () =>
      db.query(
        `insert into nwrb_monthly_readings (
           organization_id, source_id, reading_year, reading_month, initial_m3, final_m3, consumption_m3, data_source
         ) values ($1, $2, 2026, 10, 100, 160, 55, 'manual')`,
        [orgId, well4SourceId],
      ),
    true,
  );
  assert.equal(Number((await readingRow(10)).consumption_m3), 55, 'meter-replacement months are not re-derived');

  // (e) Locked months (Q2 is submitted): direct writes are rejected, verification is still allowed.
  await setAuthUid(db, null);
  // (the operator's May row from the RLS check above already exists; service role may still set a known value)
  await db.query(
    `update nwrb_monthly_readings set consumption_m3 = 3000
      where source_id = $1 and reading_year = 2026 and reading_month = 5`,
    [well4SourceId],
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `update nwrb_monthly_readings set consumption_m3 = 1
            where source_id = $1 and reading_year = 2026 and reading_month = 5`,
          [well4SourceId],
        ),
      ),
    /locked/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into nwrb_monthly_readings (organization_id, source_id, reading_year, reading_month, consumption_m3, data_source)
           values ($1, $2, 2026, 4, 10, 'manual')`,
          [orgId, well4SourceId],
        ),
      ),
    /locked/i,
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `delete from nwrb_monthly_readings where source_id = $1 and reading_year = 2026 and reading_month = 5`,
          [well4SourceId],
        ),
      ),
    /locked/i,
  );
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update nwrb_monthly_readings set verified_by = $2, verified_at = now()
          where source_id = $1 and reading_year = 2026 and reading_month = 5`,
        [well4SourceId, mgr1Id],
      ),
    true,
  );
  const mayLocked = await readingRow(5);
  assert.equal(mayLocked.verified_by, mgr1Id, 'verifying a locked month is allowed');
  assert.equal(Number(mayLocked.consumption_m3), 3000, 'locked values are unchanged');

  // (f) The activity log still saves for a locked month; the sync skips the reading instead of failing.
  await runAs(
    subUserId,
    () =>
      db.query(
        `insert into daily_activities (
           organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample
         ) values (
           $1, $2, 'production_meter_reading', $3, 'BAR Well 1',
           '{"directConsumptionM3":4000,"readingYear":2026,"readingMonth":5}'::jsonb, false
         )`,
        [orgId, subUserId, manilaTodaySql],
      ),
    true,
  );
  assert.equal(Number((await readingRow(5)).consumption_m3), 3000, 'activity sync must not rewrite a locked month');
  await setAuthUid(db, null);
  await db.query(
    `delete from daily_activities
      where organization_id = $1 and activity_type = 'production_meter_reading'
        and details->>'readingMonth' = '5'`,
    [orgId],
  );
  await db.query(`delete from nwrb_meter_replacements where source_id = $1 and date_replaced = '2026-10-10'`, [well4SourceId]);

  // Clean up temporary 061 rows & verify idempotency
  await db.query(`delete from daily_activities where id = $1`, [meterActId]);
  await db.query(`delete from nwrb_quarterly_submissions where id = $1`, [sub061Id]);
  await db.query(`delete from nwrb_meter_replacements where id = $1`, [rep061Id]);
  await db.query(`delete from nwrb_monthly_readings where source_id = $1 and reading_year = 2026`, [well4SourceId]);
  await db.exec(sql61);

  // 27j. Migration 062: Wakeboard Plant NWRB correction (well sources only; no surfacewater source)
  const sql62 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '062_nwrb_wakeboard_well_only.sql'),
    'utf8',
  );
  await setAuthUid(db, null);
  await db.exec(sql62);

  const wakeboardPlantSrcRes = await db.query<{ id: string }>(
    `select id
       from nwrb_sources
      where organization_id = $1
        and lower(btrim(source_name)) = 'wakeboard plant'`,
    [orgId],
  );
  assert.equal(wakeboardPlantSrcRes.rows.length, 0, 'Wakeboard Plant must not be registered as an NWRB source');

  const wakeboardWellsSrcRes = await db.query<{ id: string; source_name: string; source_kind: string }>(
    `select id, source_name, source_kind
       from nwrb_sources
      where organization_id = $1
        and lower(btrim(source_name)) in ('wakeboard well 1', 'wakeboard well 2', 'pavia plant')
      order by source_name`,
    [orgId],
  );
  assert.deepEqual(
    wakeboardWellsSrcRes.rows.map((r) => [r.source_name, r.source_kind]),
    [
      ['Pavia Plant', 'surfacewater'],
      ['Wakeboard Well 1', 'groundwater'],
      ['Wakeboard Well 2', 'groundwater'],
    ],
  );

  const reseed062 = await runAs(
    mgr1Id,
    () => db.query<{ cnt: number }>(`select seed_nwrb_sources_from_locations($1) as cnt`, [orgId]),
    true,
  );
  assert.equal(reseed062.rows[0].cnt, 0);

  // `production_meter_reading` rejects `Wakeboard Plant` directly, allows `Wakeboard Well 1`
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
           values ($1, $2, 'production_meter_reading', $3, 'Wakeboard Plant', false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /Wakeboard Plant uses well sources only/i,
  );

  const wbWell1Id = wakeboardWellsSrcRes.rows.find((r) => r.source_name === 'Wakeboard Well 1')!.id;
  const wbWellActId = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample
           ) values (
             $1, $2, 'production_meter_reading', $3, 'Wakeboard Well 1',
             '{"initialReadingM3":200,"finalReadingM3":520,"directConsumptionM3":320,"readingYear":2026,"readingMonth":8}'::jsonb,
             false
           ) returning id`,
          [orgId, subUserId, manilaTodaySql],
        )
      ).rows[0].id,
    true,
  );

  await setAuthUid(db, null);
  const wbSynced = (
    await db.query<{ consumption_m3: string | null; data_source: string }>(
      `select consumption_m3::text, data_source
         from nwrb_monthly_readings
        where source_id = $1 and reading_year = 2026 and reading_month = 8`,
      [wbWell1Id],
    )
  ).rows[0];
  assert.equal(Number(wbSynced.consumption_m3), 320);
  assert.equal(wbSynced.data_source, 'activity_log');

  await db.query(`delete from daily_activities where id = $1`, [wbWellActId]);
  await db.query(`delete from nwrb_monthly_readings where source_id = $1 and reading_year = 2026`, [wbWell1Id]);
  await db.exec(sql62);

  // 27k. Migration 064: NWRB permittee profiles (well groups)
  const profA = (
    await runAs(mgr1Id, () =>
      db.query<{ id: string }>(
        `insert into nwrb_permittee_profiles (organization_id, profile_name, permittee_name, mailing_address)
         values ($1, 'Wakeboard wells', 'Wakeboard Water Co.', 'Wakeboard Rd.') returning id`,
        [orgId],
      ),
      true,
    )
  ).rows[0].id;
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `insert into nwrb_permittee_profiles (organization_id, profile_name) values ($1, '  WAKEBOARD wells ')`,
          [orgId],
        ),
      ),
    /duplicate|unique/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(`insert into nwrb_permittee_profiles (organization_id, profile_name) values ($1, 'Rogue')`, [orgId]),
      ),
    /42501|row-level security/i,
  );
  const profSrcId = (
    await db.query<{ id: string }>(
      `insert into nwrb_sources (organization_id, source_name, source_kind) values ($1, 'Profile Test Well', 'groundwater') returning id`,
      [orgId],
    )
  ).rows[0].id;
  await runAs(mgr1Id, () =>
    db.query(`update nwrb_sources set permittee_profile_id = $2 where id = $1`, [profSrcId, profA]),
    true,
  );
  // another organization's profile cannot be attached
  const profOrgId = (
    await db.query<{ id: string }>(`insert into organizations (name) values ('Profile Foreign Org') returning id`)
  ).rows[0].id;
  const foreignProf = (
    await db.query<{ id: string }>(
      `insert into nwrb_permittee_profiles (organization_id, profile_name) values ($1, 'Foreign') returning id`,
      [profOrgId],
    )
  ).rows[0].id;
  await assert.rejects(
    () =>
      db.query(`update nwrb_sources set permittee_profile_id = $2 where id = $1`, [profSrcId, foreignProf]),
    /does not belong to this organization/i,
  );
  // deleting a profile returns its sources to the default profile (NULL)
  await runAs(mgr1Id, () => db.query(`delete from nwrb_permittee_profiles where id = $1`, [profA]), true);
  const afterDel = await db.query<{ permittee_profile_id: string | null }>(
    `select permittee_profile_id from nwrb_sources where id = $1`,
    [profSrcId],
  );
  assert.equal(afterDel.rows[0].permittee_profile_id, null);
  await db.query(`delete from nwrb_sources where id = $1`, [profSrcId]);
  await db.query(`delete from nwrb_permittee_profiles where id = $1`, [foreignProf]);
  await db.query(`delete from organizations where id = $1`, [profOrgId]);

  // 27l. Migration 065: Desludging site validation and two-way PMS task auto-sync
  const sql65 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '065_desludging_activity_and_pm_sync.sql'),
    'utf8',
  );
  await setAuthUid(db, null);
  await db.exec(sql65);

  const subOpLookup = await db.query<{ operator_id: string | null }>(
    `select operator_id from user_profiles where id = $1`,
    [subUserId],
  );
  const subOpId065 = subOpLookup.rows[0]?.operator_id;
  assert.ok(subOpId065, 'subUserId must have an operator_id for PM sync verification');

  // Site validation rejects desludging outside Pavia Plant / Floc Tanks / Clarifiers
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
           values ($1, $2, 'desludging', $3, 'BAR Well 1', false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /Desludging can only be logged at Pavia Plant/i,
  );

  // Seed 4 open PMS desludging tasks scheduled today for verification
  await setAuthUid(db, null);
  const pmFloc1Id = (
    await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
       values ($1, 'DESLUDG', 'Desludging of Floc Tank 1', array['Pavia Plant Floc Tank 1'], $2, 'planned', array[$3::uuid])
       returning id`,
      [orgId, manilaTodaySql, subOpId065],
    )
  ).rows[0].id;
  const pmClarAnyId = (
    await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
       values ($1, 'TANK', 'Clarifier Desludging', array['Pavia Plant'], $2, 'planned', array[$3::uuid])
       returning id`,
      [orgId, manilaTodaySql, subOpId065],
    )
  ).rows[0].id;
  const pmFloc2Id = (
    await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
       values ($1, 'DESLUDG', 'Desludging of Floc Tank 2', array['Pavia Plant Floc Tank 2'], $2, 'planned', array[$3::uuid])
       returning id`,
      [orgId, manilaTodaySql, subOpId065],
    )
  ).rows[0].id;
  const pmFlocAllId = (
    await db.query<{ id: string }>(
      `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status, assigned_operator_ids)
       values ($1, 'DESLUDG', 'Desludging of Floc Tank 1, 2 and 3', array['Pavia Plant'], $2, 'planned', array[$3::uuid])
       returning id`,
      [orgId, manilaTodaySql, subOpId065],
    )
  ).rows[0].id;

  // Operator logs Desludging for Floc Tank 1 + Clarifier 1 -> closes Floc Tank 1 & Clarifier Desludging only
  const disludgeAct1Id = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, activity_type, activity_date, site_or_well, details, notes, is_sample
           ) values (
             $1, $2, $3, 'desludging', $4, 'Pavia Plant',
             '{"units":["Pavia Plant Floc Tank 1","Pavia Plant Clarifier 1"],"runsCount":2,"dischargeClarity":"Turbid"}'::jsonb,
             'Morning desludge',
             false
           ) returning id`,
          [orgId, subUserId, subOpId065, manilaTodaySql],
        )
      ).rows[0].id,
    true,
  );

  await setAuthUid(db, null);
  const pmAfterFirst = await db.query<{ id: string; status: string; completed_by_operator_ids: string[] }>(
    `select id, status, completed_by_operator_ids
       from pm_tasks
      where id in ($1, $2, $3, $4)`,
    [pmFloc1Id, pmClarAnyId, pmFloc2Id, pmFlocAllId],
  );
  const pmStatusById = new Map(pmAfterFirst.rows.map((r) => [r.id, r]));
  assert.equal(pmStatusById.get(pmFloc1Id)?.status, 'done');
  assert.equal(pmStatusById.get(pmClarAnyId)?.status, 'done');
  assert.deepEqual(pmStatusById.get(pmFloc1Id)?.completed_by_operator_ids, [subOpId065]);
  assert.equal(pmStatusById.get(pmFloc2Id)?.status, 'planned');
  assert.equal(pmStatusById.get(pmFlocAllId)?.status, 'planned');

  // Operator logs Floc Tanks 2 & 3 -> completes cumulative Floc Tank 1, 2 and 3 task + Floc Tank 2 task
  const disludgeAct2Id = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, lead_operator_id, activity_type, activity_date, site_or_well, details, is_sample
           ) values (
             $1, $2, $3, 'desludging', $4, 'Pavia Plant',
             '{"units":["Pavia Plant Floc Tank 2","Pavia Plant Floc Tank 3"],"runsCount":1}'::jsonb,
             false
           ) returning id`,
          [orgId, subUserId, subOpId065, manilaTodaySql],
        )
      ).rows[0].id,
    true,
  );

  await setAuthUid(db, null);
  const pmAfterSecond = await db.query<{ id: string; status: string }>(
    `select id, status from pm_tasks where id in ($1, $2)`,
    [pmFloc2Id, pmFlocAllId],
  );
  for (const row of pmAfterSecond.rows) {
    assert.equal(row.status, 'done');
  }

  await db.query(`delete from daily_activities where id in ($1, $2)`, [disludgeAct1Id, disludgeAct2Id]);
  await db.query(`delete from pm_tasks where id in ($1, $2, $3, $4)`, [pmFloc1Id, pmClarAnyId, pmFloc2Id, pmFlocAllId]);
  await db.exec(sql65);

}
