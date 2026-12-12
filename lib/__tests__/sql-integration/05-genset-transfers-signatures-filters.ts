import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, VALID_PNG_SIG, VALID_WEBP_SIG, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function runGensetTransfersAndCustomMeters(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, org2Id, subUserId, subOpId, manilaTodaySql } = ctx;
  // 27c. 055 Non-destructive seed, genset-safe merge, facility-root capacity & atomic transfer_genset RPC
  const org2LocsBefore55 = await db.query<{ count: string }>(
    `select count(*)::text as count from pm_locations where organization_id = $1`,
    [org2Id],
  );
  const sql55 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '055_non_destructive_seed_and_genset_hardening.sql'),
    'utf8',
  );
  await setAuthUid(db, null);
  // Simulate upgrading an existing 054 database that does not yet have max_active_gensets,
  // then re-apply 056 so 056 triggers/FKs and functions stay in sync.
  const sql56 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '056_location_fks_genset_assignments_and_event_genset_ids.sql'),
    'utf8',
  );
  await db.exec(`alter table pm_locations drop column if exists max_active_gensets;`);
  await db.exec(sql55);
  await db.exec(sql56);

  // 055 must NOT seed BPWI sites into unrelated org2Id
  const org2LocsAfter55 = await db.query<{ count: string }>(
    `select count(*)::text as count from pm_locations where organization_id = $1`,
    [org2Id],
  );
  assert.equal(org2LocsAfter55.rows[0]?.count, org2LocsBefore55.rows[0]?.count);

  // Check max_active_gensets defaults (Pavia Plant = 2, Zones/Bulk = 0, BAR Well 1 = 1)
  const capCheck = await db.query<{ name: string; max_active_gensets: number }>(
    `select name, max_active_gensets from pm_locations where organization_id = $1 and name in ('Pavia Plant', 'BAR Phase 1', 'DHP Bulk Meter', 'BAR Well 1') order by name`,
    [orgId],
  );
  const capMap = new Map(capCheck.rows.map((r) => [r.name, r.max_active_gensets]));
  assert.equal(capMap.get('Pavia Plant'), 2);
  assert.equal(capMap.get('BAR Well 1'), 1);
  assert.equal(capMap.get('BAR Phase 1'), 0);
  assert.equal(capMap.get('DHP Bulk Meter'), 0);

  // Non-destructive seed preserves admin edits (reactivating PRR Well 2 & custom notes)
  await db.query(
    `update pm_locations set is_active = true, notes = 'Rehabilitated by admin' where organization_id = $1 and name = 'PRR Well 2'`,
    [orgId],
  );
  await db.query(`select seed_bpwi_site_topology($1::uuid)`, [orgId]);
  const prr2AfterSeed = await db.query<{ is_active: boolean; notes: string }>(
    `select is_active, notes from pm_locations where organization_id = $1 and name = 'PRR Well 2'`,
    [orgId],
  );
  assert.equal(prr2AfterSeed.rows[0]?.is_active, true);
  assert.equal(prr2AfterSeed.rows[0]?.notes, 'Rehabilitated by admin');
  await db.query(
    `update pm_locations set is_active = false, notes = 'Inactive deep well' where organization_id = $1 and name = 'PRR Well 2'`,
    [orgId],
  );

  // State invariants: active with null location rejected; under_repair with location rejected; zone rejected; inactive rejected
  await setAuthUid(db, adminId);
  await assert.rejects(
    () =>
      db.query(
        `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD1', 'active', null)`,
        [orgId],
      ),
    /gensets_status_location_chk|assigned to a host site/i,
  );
  await assert.rejects(
    () =>
      db.query(
        `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD2', 'under_repair', 'BAR Well 1')`,
        [orgId],
      ),
    /gensets_status_location_chk/i,
  );
  await assert.rejects(
    () =>
      db.query(
        `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD3', 'active', 'BAR Phase 1')`,
        [orgId],
      ),
    /cannot host a genset/i,
  );
  await assert.rejects(
    () =>
      db.query(
        `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAD4', 'active', 'PRR Well 2')`,
        [orgId],
      ),
    /inactive and cannot host/i,
  );

  // Facility-root capacity: BAR Well 1 + BAR Well 1 Pumphouse share root limit = 1
  const gsBar1 = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, kva_rating, status, current_location)
     values ($1, 'GS-BAR1', '80 kVA', 'active', 'BAR Well 1') returning id`,
    [orgId],
  );
  const gsBar1Id = gsBar1.rows[0].id;
  await assert.rejects(
    () =>
      db.query(
        `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAR1B', 'active', 'BAR Well 1 Pumphouse')`,
        [orgId],
      ),
    /already has 1 active genset\(s\)/i,
  );

  // Pavia Plant supports 2 active gensets and rejects a 3rd
  const gsPav1 = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-PAV1', 'active', 'Pavia Plant') returning id`,
    [orgId],
  );
  const gsPav2 = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-PAV2', 'active', 'Pavia Plant') returning id`,
    [orgId],
  );
  await assert.rejects(
    () =>
      db.query(
        `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-PAV3', 'active', 'Pavia Plant')`,
        [orgId],
      ),
    /already has 2 active genset\(s\)/i,
  );

  // Atomic transfer_genset RPC: operator rejected (RBAC), backdated move + status-only transition as admin + immutable genset_transfers + blocked hard-delete
  const backdatedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
  await assert.rejects(
    () =>
      runAs(
        subUserId,
        () =>
          db.query(
            `select transfer_genset($1::uuid, 'BAR Well 2', 'active', $2::timestamptz, 'Unauthorized op move')`,
            [gsBar1Id, backdatedAt],
          ),
      ),
    /Only admins, schedulers, or granted department heads can transfer gensets/i,
  );

  const trRpc1 = await runAs(
    adminId,
    async () =>
      (
        await db.query<{ transfer_genset: { changed: boolean; transfer_id: string } }>(
          `select transfer_genset($1::uuid, 'BAR Well 2', 'active', $2::timestamptz, 'Scheduled backup swap')`,
          [gsBar1Id, backdatedAt],
        )
      ).rows[0].transfer_genset,
    true,
  );
  assert.equal(trRpc1.changed, true);
  assert.ok(trRpc1.transfer_id);

  const trRow1 = await db.query<{ from_location: string; to_location: string; from_status: string; to_status: string; reason: string }>(
    `select from_location, to_location, from_status, to_status, reason from genset_transfers where id = $1`,
    [trRpc1.transfer_id],
  );
  assert.deepEqual(trRow1.rows[0], {
    from_location: 'BAR Well 1',
    to_location: 'BAR Well 2',
    from_status: 'active',
    to_status: 'active',
    reason: 'Scheduled backup swap',
  });

  // Status change (active -> under_repair) clears current_location & logs status transition atomically
  const trRpc2 = await runAs(
    adminId,
    async () =>
      (
        await db.query<{ transfer_genset: { changed: boolean; transfer_id: string; genset: { status: string; current_location: string | null } } }>(
          `select transfer_genset($1::uuid, null, 'under_repair', now(), 'Alternator fault')`,
          [gsBar1Id],
        )
      ).rows[0].transfer_genset,
    true,
  );
  assert.equal(trRpc2.genset.status, 'under_repair');
  assert.equal(trRpc2.genset.current_location, null);

  // Direct client UPDATE / DELETE on genset_transfers is denied (even for admins)
  await setAuthUid(db, adminId);
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () => db.query(`update genset_transfers set reason = 'Tampered' where id = $1`, [trRpc1.transfer_id]),
    /permission denied|row-level security/i,
  );
  await db.exec('rollback;');
  await db.exec('begin; set local role authenticated;');
  await assert.rejects(
    () => db.query(`delete from genset_transfers where id = $1`, [trRpc1.transfer_id]),
    /permission denied|row-level security/i,
  );
  await db.exec('rollback;');

  // Hard-deleting a genset with history is blocked; deleting an unused genset without history succeeds
  await setAuthUid(db, adminId);
  await assert.rejects(
    () => db.query(`delete from gensets where id = $1`, [gsBar1Id]),
    /relocation or status history|Set its status to Retired/i,
  );
  await db.query(`delete from gensets where id = $1`, [gsPav2.rows[0].id]);

  // Genset-safe merge_pm_location: updates gensets + transfers and rejects capacity overflow
  const legMergeSrc = await db.query<{ id: string }>(
    `insert into pm_locations (organization_id, name, sort_order, site_type) values ($1, 'Temp Merge Well', 200, 'well') returning id`,
    [orgId],
  );
  const bar3Loc = await db.query<{ id: string }>(
    `select id from pm_locations where organization_id = $1 and name = 'BAR Well 3'`,
    [orgId],
  );
  const bar4Loc = await db.query<{ id: string }>(
    `select id from pm_locations where organization_id = $1 and name = 'BAR Well 4'`,
    [orgId],
  );
  const gsMergeUnit = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-MERGE', 'active', 'Temp Merge Well') returning id`,
    [orgId],
  );
  const gsBar4Unit = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, status, current_location) values ($1, 'GS-BAR4', 'active', 'BAR Well 4') returning id`,
    [orgId],
  );

  // Merging Temp Merge Well into BAR Well 3 updates GS-MERGE cleanly with 0 fake transfer rows
  const trCountBeforeMerge = await db.query<{ count: string }>(
    `select count(*)::text as count from genset_transfers where genset_id = $1`,
    [gsMergeUnit.rows[0].id],
  );
  const mergeGsRes = await runAs(
    adminId,
    async () =>
      (
        await db.query<{ merge_pm_location: { gensets_updated: number; target_name: string } }>(
          `select merge_pm_location($1::uuid, $2::uuid)`,
          [legMergeSrc.rows[0].id, bar3Loc.rows[0].id],
        )
      ).rows[0].merge_pm_location,
    true,
  );
  assert.equal(mergeGsRes.gensets_updated, 1);
  assert.equal(mergeGsRes.target_name, 'BAR Well 3');
  const trCountAfterMerge = await db.query<{ count: string }>(
    `select count(*)::text as count from genset_transfers where genset_id = $1`,
    [gsMergeUnit.rows[0].id],
  );
  assert.equal(trCountAfterMerge.rows[0]?.count, trCountBeforeMerge.rows[0]?.count);

  // Merging BAR Well 3 (GS-MERGE) into occupied BAR Well 4 (GS-BAR4) is rejected for capacity > 1
  await assert.rejects(
    () =>
      runAs(
        adminId,
        () => db.query(`select merge_pm_location($1::uuid, $2::uuid)`, [bar3Loc.rows[0].id, bar4Loc.rows[0].id]),
        true,
      ),
    /exceed target facility capacity/i,
  );

  // Cleanup test gensets
  await setAuthUid(db, null);
  await db.query(`delete from gensets where id in ($1, $2, $3)`, [
    gsPav1.rows[0].id,
    gsMergeUnit.rows[0].id,
    gsBar4Unit.rows[0].id,
  ]);
  await db.query(`update gensets set status = 'retired', current_location = null where id = $1`, [gsBar1Id]);

  // Re-running 055 migration is idempotent
  await db.exec(sql55);

  // 27d. 056 Location FKs, pm_task_locations, rename propagation, temporal genset_assignments/swap & event-time genset_id
  await setAuthUid(db, null);
  await db.exec(sql56);

  // Dual-write location_id + backfill + rename propagation across all tables without fake transfers
  const renSrc = await db.query<{ id: string }>(
    `insert into pm_locations (organization_id, name, sort_order, site_type)
     values ($1, 'Rename Well Old', 210, 'well') returning id`,
    [orgId],
  );
  const renSrcId = renSrc.rows[0].id;
  const gsSwapA = await db.query<{ id: string; location_id: string | null }>(
    `insert into gensets (organization_id, control_no, kva_rating, status, current_location)
     values ($1, 'GS-SWAPA', '90 kVA', 'active', 'Rename Well Old') returning id, location_id`,
    [orgId],
  );
  assert.equal(gsSwapA.rows[0]?.location_id, renSrcId);

  const renPm = await db.query<{ id: string }>(
    `insert into pm_tasks (organization_id, activity_type, title, locations, asset, scheduled_date, status)
     values ($1, 'GENSET', 'Genset Weekly PMS', array['Rename Well Old'], 'GS-OLD', $2, 'planned') returning id`,
    [orgId, manilaTodaySql],
  );
  const ptlCheck = await db.query<{ location_id: string }>(
    `select location_id from pm_task_locations where pm_task_id = $1`,
    [renPm.rows[0].id],
  );
  assert.equal(ptlCheck.rows[0]?.location_id, renSrcId);

  // Rename 'Rename Well Old' -> 'Rename Well New' and confirm propagation + 0 fake transfers
  await setAuthUid(db, adminId);
  await db.query(`update pm_locations set name = 'Rename Well New' where id = $1`, [renSrcId]);
  await setAuthUid(db, null);

  const renamedGs = await db.query<{ current_location: string; location_id: string | null }>(
    `select current_location, location_id from gensets where id = $1`,
    [gsSwapA.rows[0].id],
  );
  assert.equal(renamedGs.rows[0]?.current_location, 'Rename Well New');
  assert.equal(renamedGs.rows[0]?.location_id, renSrcId);

  const renamedPm = await db.query<{ locations: string[] }>(
    `select locations from pm_tasks where id = $1`,
    [renPm.rows[0].id],
  );
  assert.deepEqual(renamedPm.rows[0]?.locations, ['Rename Well New']);

  const renamedTrCount = await db.query<{ count: string }>(
    `select count(*)::text as count from genset_transfers where genset_id = $1`,
    [gsSwapA.rows[0].id],
  );
  assert.equal(renamedTrCount.rows[0]?.count, '0');

  // Second active genset at BAR Well 5 -> direct atomic swap_gensets(GS-SWAPA, GS-SWAPB) without yard staging
  const gsSwapB = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, kva_rating, status, current_location)
     values ($1, 'GS-SWAPB', '120 kVA', 'active', 'BAR Well 5') returning id`,
    [orgId],
  );
  const tBeforeSwap = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const tAtSwap = new Date(Date.now() - 2 * 86_400_000).toISOString();

  // First anchor GS-SWAPA & GS-SWAPB at earlier timestamp cleanly via backdated initial assignment or direct swap
  // Note: since neither has prior transfers, swap_gensets shifts seed rows before tAtSwap cleanly
  const swapRes = await runAs(
    adminId,
    async () =>
      (
        await db.query<{ swap_gensets: { genset_a: { current_location: string }; genset_b: { current_location: string } } }>(
          `select swap_gensets($1::uuid, $2::uuid, $3::timestamptz, 'Load balancing swap')`,
          [gsSwapA.rows[0].id, gsSwapB.rows[0].id, tAtSwap],
        )
      ).rows[0].swap_gensets,
    true,
  );
  assert.equal(swapRes.genset_a.current_location, 'BAR Well 5');
  assert.equal(swapRes.genset_b.current_location, 'Rename Well New');

  // Backdated overlapping transfer onto BAR Well 5 (which already held GS-SWAPB before tAtSwap and GS-SWAPA after tAtSwap) MUST be rejected by deferred trigger
  const gsOverlap = await db.query<{ id: string }>(
    `insert into gensets (organization_id, control_no, status, current_location)
     values ($1, 'GS-OVERLAP', 'active', 'BAR Well 3') returning id`,
    [orgId],
  );
  await assert.rejects(
    () =>
      runAs(
        adminId,
        () =>
          db.query(
            `select transfer_genset($1::uuid, 'BAR Well 5', 'active', $2::timestamptz, 'Invalid backdated overlap')`,
            [gsOverlap.rows[0].id, tBeforeSwap],
          ),
        true,
      ),
    /already has 1 active genset\(s\)/i,
  );

  // Event-time genset_id + offline stale roster reconciliation on daily_activities
  // Log activity occurring BEFORE swap at BAR Well 5 while passing stale post-swap (GS-SWAPA, genset_assigned_at < effective_from) or null genset_id
  await setAuthUid(db, null);
  const staleActRes = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string; genset_id: string | null; location_id: string | null }>(
          `insert into daily_activities (
             organization_id, logged_by, activity_type, activity_date, started_at, completed_at,
             site_or_well, genset_id, genset_assigned_at, is_sample
           ) values (
             $1, $2, 'genset_monitoring', $3, $4::timestamptz, $4::timestamptz,
             'BAR Well 5', $5::uuid, $6::timestamptz, false
           ) returning id, genset_id, location_id`,
          [
            orgId,
            subUserId,
            manilaTodaySql,
            new Date(Date.now() - 86_400_000).toISOString(), // 1 day ago (after tAtSwap -> GS-SWAPA is at BAR Well 5)
            gsSwapB.rows[0].id, // stale cached unit from before swap
            new Date(Date.now() - 10 * 86_400_000).toISOString(), // older roster snapshot
          ],
        )
      ).rows[0],
    true,
  );
  assert.equal(staleActRes.genset_id, gsSwapA.rows[0].id, 'Expected stale offline genset_id to reconcile to GS-SWAPA at event time');
  assert.ok(staleActRes.location_id);

  // Operator closing GENSET PM task after swap resolves completion-time GS-SWAPA & updates asset tag despite trg_enforce_operator_pm_update!
  const pmDoneAfterSwap = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ completed_genset_id: string | null; asset: string | null }>(
          `update pm_tasks
              set status = 'done',
                  completed_at = $2,
                  completed_by_operator_ids = array[$3::uuid]
            where id = $1
            returning completed_genset_id, asset`,
          [renPm.rows[0].id, manilaTodaySql, subOpId],
        )
      ).rows[0],
    true,
  );
  assert.equal(pmDoneAfterSwap.completed_genset_id, gsSwapB.rows[0].id);
  assert.equal(pmDoneAfterSwap.asset, 'GS-SWAPB (120 kVA)');

  // Deleting a genset referenced by daily_activities or PM completions is blocked; retiring succeeds
  await setAuthUid(db, adminId);
  await assert.rejects(
    () => db.query(`delete from gensets where id = $1`, [gsSwapA.rows[0].id]),
    /Cannot delete genset/i,
  );

  // Cleanup 056 test records
  await setAuthUid(db, null);
  await db.query(`delete from daily_activities where id = $1`, [staleActRes.id]);
  await db.query(`delete from pm_tasks where id = $1`, [renPm.rows[0].id]);
  await db.query(`delete from gensets where id = $1`, [gsOverlap.rows[0].id]);
  await db.query(`update gensets set status = 'retired', current_location = null, location_id = null where id in ($1, $2)`, [
    gsSwapA.rows[0].id,
    gsSwapB.rows[0].id,
  ]);
  await db.query(`delete from pm_locations where id = $1`, [renSrcId]);

  // Re-running 056 migration is idempotent
  await db.exec(sql56);

  // 27e. Migration 057: Pavia Plant configurable meter labels, custom_meters, and Belcy Bldg. 1" Commercial tap
  const sql57 = fs.readFileSync(path.join(MIGRATIONS_DIR, '057_pavia_plant_meters.sql'), 'utf8');
  await setAuthUid(db, null);
  await db.exec(sql57);

  await runAs(
    adminId,
    async () => {
      await db.query(
        `insert into pavia_plant_config (
           organization_id, belcy_meter_serial, meter_labels, custom_meters
         ) values ($1, 'BLC-001', $2::jsonb, $3::jsonb)
         on conflict (organization_id) do update
           set belcy_meter_serial = excluded.belcy_meter_serial,
               meter_labels = excluded.meter_labels,
               custom_meters = excluded.custom_meters`,
        [
          orgId,
          JSON.stringify({ intake_raw_m3: 'Intake Main 8"' }),
          JSON.stringify([{ key: 'custom_cip_rinse', name: 'CIP Rinse', unit: 'm³', isActive: true, sortOrder: 10 }]),
        ],
      );
    },
    true,
  );

  const paviaCfg057 = await db.query<{
    belcy_meter_serial: string | null;
    meter_labels: Record<string, string>;
    custom_meters: Array<{ key: string }>;
  }>(`select belcy_meter_serial, meter_labels, custom_meters from pavia_plant_config where organization_id = $1`, [
    orgId,
  ]);
  assert.equal(paviaCfg057.rows[0]?.belcy_meter_serial, 'BLC-001');
  assert.equal(paviaCfg057.rows[0]?.meter_labels?.intake_raw_m3, 'Intake Main 8"');
  assert.equal(paviaCfg057.rows[0]?.custom_meters?.[0]?.key, 'custom_cip_rinse');

  // Operator logs draft reading with Belcy 1" & custom meter readings; negative or non-object values fail
  const paviaRead057 = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into pavia_plant_daily_readings (
             organization_id, reading_date, power_meter_kwh, intake_raw_m3, pre_mmf_m3,
             post_bf_product_m3, belcy_commercial_m3, distribution_m3, free_water_m3, custom_meter_readings
           ) values ($1, '2026-12-29', 150, 1200, 1150, 1100, 24.5, 950, 40, '{"custom_cip_rinse": 15.5}'::jsonb)
           returning id`,
          [orgId],
        )
      ).rows[0].id,
    true,
  );

  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `update pavia_plant_daily_readings set belcy_commercial_m3 = -1 where id = $1`,
          [paviaRead057],
        ),
      ),
    /belcy_commercial_m3|check constraint/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `update pavia_plant_daily_readings set custom_meter_readings = '[]'::jsonb where id = $1`,
          [paviaRead057],
        ),
      ),
    /custom_meter_readings must be a JSON object|pavia_plant_daily_readings_custom_obj_chk/i,
  );

  // Operator can edit unverified row, then after mgr1 verifies, operator cannot edit Belcy or custom readings
  await runAs(
    subUserId,
    () =>
      db.query(
        `update pavia_plant_daily_readings
            set belcy_commercial_m3 = 26, custom_meter_readings = '{"custom_cip_rinse": 18}'::jsonb
          where id = $1`,
        [paviaRead057],
      ),
    true,
  );
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update pavia_plant_daily_readings set verified_by = $2, verified_at = now() where id = $1`,
        [paviaRead057, mgr1Id],
      ),
    true,
  );
  await runAs(
    subUserId,
    () =>
      db.query(
        `update pavia_plant_daily_readings set belcy_commercial_m3 = 30 where id = $1`,
        [paviaRead057],
      ),
    true,
  );
  await setAuthUid(db, null);
  const afterOpVerifiedCheck = await db.query<{ belcy_commercial_m3: string }>(
    `select belcy_commercial_m3::text from pavia_plant_daily_readings where id = $1`,
    [paviaRead057],
  );
  assert.equal(Number(afterOpVerifiedCheck.rows[0]?.belcy_commercial_m3), 26);
  await db.query(`delete from pavia_plant_daily_readings where id = $1`, [paviaRead057]);
  await db.exec(sql57);

}

export async function runSignaturesAndWashedFilters(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, opId, subUserId, assignedUserId, schedUserId, manilaTodaySql } = ctx;
  // 27f. Migration 058: User profile signatures, save_my_signature() RPC & report/activity signature stamps
  const sql58 = fs.readFileSync(path.join(MIGRATIONS_DIR, '058_user_signatures_and_report_stamps.sql'), 'utf8');
  await setAuthUid(db, null);
  await db.exec(sql58);
  const validPngSig = VALID_PNG_SIG;
  const validWebpSig = VALID_WEBP_SIG;

  // save_my_signature saves caller signature cleanly, clears on null, and rejects invalid formats or >200 KB payloads
  const saveOpRes = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ save_my_signature: { saved: boolean; signature_updated_at: string | null } }>(
          `select save_my_signature($1)`,
          [validPngSig],
        )
      ).rows[0].save_my_signature,
    true,
  );
  assert.equal(saveOpRes.saved, true);
  assert.ok(saveOpRes.signature_updated_at);

  await setAuthUid(db, null);
  const profAfterOpSave = await db.query<{ id: string; signature_data: string | null }>(
    `select id, signature_data from user_profiles where id in ($1, $2)`,
    [subUserId, mgr1Id],
  );
  assert.equal(profAfterOpSave.rows.find((r) => r.id === subUserId)?.signature_data, validPngSig);
  assert.equal(profAfterOpSave.rows.find((r) => r.id === mgr1Id)?.signature_data ?? null, null);

  await assert.rejects(
    () => runAs(subUserId, () => db.query(`select save_my_signature('data:image/svg+xml;base64,PHN2Zz4=')`)),
    /PNG or WebP/i,
  );
  await assert.rejects(
    () => runAs(subUserId, () => db.query(`select save_my_signature($1)`, [`data:image/png;base64,${'A'.repeat(200010)}`])),
    /PNG or WebP/i,
  );

  const clearOpRes = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ save_my_signature: { saved: boolean; signature_updated_at: string | null } }>(
          `select save_my_signature(null)`,
        )
      ).rows[0].save_my_signature,
    true,
  );
  assert.equal(clearOpRes.saved, false);
  assert.equal(clearOpRes.signature_updated_at, null);

  await runAs(mgr1Id, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);

  // accomplishment_reports: submitter can stamp prepared_signature_data, cannot forge checked_signature_data; returning clears checked_signature_data
  const rep058Id = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into accomplishment_reports (
             organization_id, report_date, submitted_by, assigned_head_id, status, prepared_signature_data
           ) values ($1, '2026-12-29', $2, $3, 'draft', $4) returning id`,
          [orgId, subUserId, mgr1Id, validPngSig],
        )
      ).rows[0].id,
    true,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `update accomplishment_reports set checked_signature_data = $2 where id = $1`,
          [rep058Id, validWebpSig],
        ),
      ),
    /review fields/i,
  );
  await runAs(
    subUserId,
    () => db.query(`update accomplishment_reports set status = 'submitted' where id = $1`, [rep058Id]),
    true,
  );
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update accomplishment_reports
            set status = 'checked', checked_by = $2, checked_at = now(), checked_signature_data = $3
          where id = $1`,
        [rep058Id, mgr1Id, validWebpSig],
      ),
    true,
  );
  await setAuthUid(db, null);
  const checkedRepRow = await db.query<{ checked_signature_data: string | null }>(
    `select checked_signature_data from accomplishment_reports where id = $1`,
    [rep058Id],
  );
  assert.equal(checkedRepRow.rows[0]?.checked_signature_data, validWebpSig);

  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update accomplishment_reports
            set status = 'returned', head_remarks = 'Recheck readings', checked_by = null, checked_at = null, checked_signature_data = null
          where id = $1`,
        [rep058Id],
      ),
    true,
  );
  await setAuthUid(db, null);
  const returnedRepRow = await db.query<{ checked_signature_data: string | null }>(
    `select checked_signature_data from accomplishment_reports where id = $1`,
    [rep058Id],
  );
  assert.equal(returnedRepRow.rows[0]?.checked_signature_data ?? null, null);
  await db.query(`delete from accomplishment_reports where id = $1`, [rep058Id]);

  // daily_activities: operator can stamp prepared_signature_data, cannot forge verified_signature_data; self-undo & flagging clear verified_signature_data
  const act058Id = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, activity_type, activity_date, site_or_well, status, prepared_signature_data, is_sample
           ) values ($1, $2, 'backwash', $3, 'Pavia Plant', 'submitted', $4, false) returning id`,
          [orgId, subUserId, manilaTodaySql, validPngSig],
        )
      ).rows[0].id,
    true,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(`update daily_activities set verified_signature_data = $2 where id = $1`, [act058Id, validWebpSig]),
      ),
    /verification fields/i,
  );

  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update daily_activities
            set status = 'verified', verified_by = $2, verified_at = now(), verified_signature_data = $3
          where id = $1`,
        [act058Id, mgr1Id, validWebpSig],
      ),
    true,
  );
  // Mgr self-undo within 10m resets verified_signature_data
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update daily_activities
            set status = 'submitted', verified_by = null, verified_at = null, review_note = null, verified_signature_data = null
          where id = $1`,
        [act058Id],
      ),
    true,
  );
  await setAuthUid(db, null);
  const undoneActRow = await db.query<{ status: string; verified_signature_data: string | null }>(
    `select status, verified_signature_data from daily_activities where id = $1`,
    [act058Id],
  );
  assert.equal(undoneActRow.rows[0]?.status, 'submitted');
  assert.equal(undoneActRow.rows[0]?.verified_signature_data ?? null, null);

  // Scheduler verifies with signature, then flags and trigger clears verified_signature_data
  await runAs(
    schedUserId,
    () =>
      db.query(
        `update daily_activities
            set status = 'verified', verified_by = $2, verified_at = now(), verified_signature_data = $3
          where id = $1`,
        [act058Id, schedUserId, validWebpSig],
      ),
    true,
  );
  await runAs(
    schedUserId,
    () =>
      db.query(
        `update daily_activities
            set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Photo blurry', verified_signature_data = null
          where id = $1`,
        [act058Id, schedUserId],
      ),
    true,
  );
  await setAuthUid(db, null);
  const flaggedActRow = await db.query<{ status: string; verified_signature_data: string | null }>(
    `select status, verified_signature_data from daily_activities where id = $1`,
    [act058Id],
  );
  assert.equal(flaggedActRow.rows[0]?.status, 'flagged');
  assert.equal(flaggedActRow.rows[0]?.verified_signature_data ?? null, null);

  await db.query(`delete from daily_activities where id = $1`, [act058Id]);
  await db.query(`update user_profiles set signature_data = null, signature_updated_at = null where id in ($1, $2)`, [
    subUserId,
    mgr1Id,
  ]);
  await db.exec(sql58);

  // 27g. Migration 059: Private `user_signatures` isolation, server-bound stamps, and post-submission immutability
  const sql59 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '059_server_bound_signatures_and_private_table.sql'),
    'utf8',
  );
  // Seed a legacy `user_profiles.signature_data` value to verify backfill + column drop
  await setAuthUid(db, null);
  await db.query(
    `update user_profiles set signature_data = $2, signature_updated_at = now() where id = $1`,
    [subUserId, validPngSig],
  );
  await db.exec(sql59);

  const droppedSigCols = await db.query<{ column_name: string }>(
    `select column_name
       from information_schema.columns
      where table_schema = 'public'
        and table_name = 'user_profiles'
        and column_name in ('signature_data', 'signature_updated_at')`,
  );
  assert.equal(droppedSigCols.rows.length, 0, '059 must drop signature columns from org-readable user_profiles');

  const backfilledSubSig = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ signature_data: string | null }>(
          `select signature_data from public.user_signatures where user_id = $1`,
          [subUserId],
        )
      ).rows[0]?.signature_data ?? null,
    true,
  );
  assert.equal(backfilledSubSig, validPngSig, '059 must backfill signature_data into user_signatures');

  // Owner-only RLS isolation on `user_signatures`: colleagues AND admins cannot read another user's signature
  await runAs(mgr1Id, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);
  await runAs(adminId, () => db.query(`select save_my_signature($1)`, [validWebpSig]), true);

  const subReadsMgrSig = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ user_id: string }>(
          `select user_id from public.user_signatures where user_id = $1`,
          [mgr1Id],
        )
      ).rows,
    true,
  );
  assert.equal(subReadsMgrSig.length, 0, 'Operator must not read colleague or manager signature');

  const adminReadsMgrSig = await runAs(
    adminId,
    async () =>
      (
        await db.query<{ user_id: string }>(
          `select user_id from public.user_signatures where user_id = $1`,
          [mgr1Id],
        )
      ).rows,
    true,
  );
  assert.equal(adminReadsMgrSig.length, 0, 'Even admin must not read another user signature directly');

  // `daily_activities`: forged prepared/verified signatures are overwritten from caller's `user_signatures` & locked on submit
  const act059Id = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (
             organization_id, logged_by, activity_type, activity_date, site_or_well, status, prepared_signature_data, is_sample
           ) values ($1, $2, 'backwash', $3, 'Pavia Plant', 'submitted', $4, false) returning id`,
          [orgId, subUserId, manilaTodaySql, validWebpSig],
        )
      ).rows[0].id,
    true,
  );
  await setAuthUid(db, null);
  const insertedAct059 = (
    await db.query<{ prepared_signature_data: string | null }>(
      `select prepared_signature_data from daily_activities where id = $1`,
      [act059Id],
    )
  ).rows[0];
  assert.equal(
    insertedAct059?.prepared_signature_data,
    validPngSig,
    'prepared_signature_data on insert must bind to caller saved profile signature, ignoring forged client payload',
  );

  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(`update daily_activities set prepared_signature_data = null where id = $1`, [act059Id]),
      ),
    /cannot be modified after submission/i,
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(`update daily_activities set prepared_signature_data = $2 where id = $1`, [
          act059Id,
          validWebpSig,
        ]),
      ),
    /read-only/i,
  );
  await assert.rejects(
    () =>
      runAs(adminId, () =>
        db.query(`update daily_activities set prepared_signature_data = $2 where id = $1`, [
          act059Id,
          validWebpSig,
        ]),
      ),
    /cannot be modified after submission/i,
  );

  // Verifier stamping binds verified_by and verified_signature_data to auth.uid()
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update daily_activities
            set status = 'verified', verified_by = $2, verified_at = now(), verified_signature_data = $3
          where id = $1`,
        [act059Id, adminId, validPngSig],
      ),
    true,
  );
  await setAuthUid(db, null);
  const verifiedAct059 = (
    await db.query<{ verified_by: string | null; verified_signature_data: string | null }>(
      `select verified_by, verified_signature_data from daily_activities where id = $1`,
      [act059Id],
    )
  ).rows[0];
  assert.equal(verifiedAct059?.verified_by, mgr1Id, 'verified_by must bind to caller auth.uid()');
  assert.equal(
    verifiedAct059?.verified_signature_data,
    validWebpSig,
    'verified_signature_data must come from caller user_signatures',
  );

  // Flagging clears verified_signature_data; owner editing while flagged binds to owner's current (cleared) signature
  await runAs(
    adminId,
    () =>
      db.query(
        `update daily_activities
            set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Retake'
          where id = $1`,
        [act059Id, adminId],
      ),
    true,
  );
  await runAs(subUserId, () => db.query(`select save_my_signature(null)`), true);
  await runAs(
    subUserId,
    () =>
      db.query(
        `update daily_activities
            set status = 'submitted', prepared_signature_data = $2
          where id = $1`,
        [act059Id, validWebpSig],
      ),
    true,
  );
  await setAuthUid(db, null);
  const resubmittedAct059 = (
    await db.query<{ prepared_signature_data: string | null; verified_signature_data: string | null }>(
      `select prepared_signature_data, verified_signature_data from daily_activities where id = $1`,
      [act059Id],
    )
  ).rows[0];
  assert.equal(resubmittedAct059?.verified_signature_data ?? null, null);
  assert.equal(
    resubmittedAct059?.prepared_signature_data ?? null,
    null,
    'When caller has no saved profile signature, submitted prepared_signature_data cannot be spoofed',
  );
  await db.query(`delete from daily_activities where id = $1`, [act059Id]);

  // `accomplishment_reports`: forged prepared & checked stamps are overridden server-side and locked after submission
  await runAs(subUserId, () => db.query(`select save_my_signature($1)`, [validPngSig]), true);
  const rep059Id = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into accomplishment_reports (
             organization_id, report_date, submitted_by, assigned_head_id, status, prepared_signature_data
           ) values ($1, '2026-12-30', $2, $3, 'draft', $4) returning id`,
          [orgId, subUserId, mgr1Id, validWebpSig],
        )
      ).rows[0].id,
    true,
  );
  await setAuthUid(db, null);
  const draftRep059 = (
    await db.query<{ prepared_signature_data: string | null }>(
      `select prepared_signature_data from accomplishment_reports where id = $1`,
      [rep059Id],
    )
  ).rows[0];
  assert.equal(draftRep059?.prepared_signature_data, validPngSig);

  await runAs(
    subUserId,
    () => db.query(`update accomplishment_reports set status = 'submitted' where id = $1`, [rep059Id]),
    true,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(`update accomplishment_reports set prepared_signature_data = null where id = $1`, [rep059Id]),
      ),
    /cannot be modified after submission/i,
  );

  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update accomplishment_reports
            set status = 'checked', checked_by = $2, checked_at = now(), checked_signature_data = $3
          where id = $1`,
        [rep059Id, adminId, validPngSig],
      ),
    true,
  );
  await setAuthUid(db, null);
  const checkedRep059 = (
    await db.query<{ checked_by: string | null; checked_signature_data: string | null }>(
      `select checked_by, checked_signature_data from accomplishment_reports where id = $1`,
      [rep059Id],
    )
  ).rows[0];
  assert.equal(checkedRep059?.checked_by, mgr1Id);
  assert.equal(checkedRep059?.checked_signature_data, validWebpSig);
  await db.query(`delete from accomplishment_reports where id = $1`, [rep059Id]);

  // `job_orders`: prepared signature bound on creation & locked; completed verifier stamp bound to supervisor only
  const jo059Id = await runAs(
    adminId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into job_orders (
             organization_id, jo_number, title, assigned_operator_ids, created_by, prepared_signature_data, is_sample
           ) values ($1, 'AUTO', 'Sig Guard JO 059', array[$2]::uuid[], $3, $4, false) returning id`,
          [orgId, opId, adminId, validPngSig],
        )
      ).rows[0].id,
    true,
  );
  await setAuthUid(db, null);
  const insertedJo059 = (
    await db.query<{ prepared_signature_data: string | null }>(
      `select prepared_signature_data from job_orders where id = $1`,
      [jo059Id],
    )
  ).rows[0];
  assert.equal(
    insertedJo059?.prepared_signature_data,
    validWebpSig,
    'job_orders prepared_signature_data must bind to adminId saved user_signatures',
  );
  await assert.rejects(
    () =>
      runAs(adminId, () =>
        db.query(`update job_orders set prepared_signature_data = null where id = $1`, [jo059Id]),
      ),
    /cannot be modified after creation/i,
  );

  // Non-supervisor completing JO cannot forge verified_signature_data
  await runAs(
    assignedUserId,
    () =>
      db.query(
        `update job_orders set status = 'completed', verified_signature_data = $2 where id = $1`,
        [jo059Id, validPngSig],
      ),
    true,
  );
  await setAuthUid(db, null);
  const opCompletedJo059 = (
    await db.query<{ verified_signature_data: string | null }>(
      `select verified_signature_data from job_orders where id = $1`,
      [jo059Id],
    )
  ).rows[0];
  assert.equal(
    opCompletedJo059?.verified_signature_data ?? null,
    null,
    'Non-supervisor completing job_order must not stamp verified_signature_data',
  );

  // Reopen as admin and complete as admin -> stamps adminId's saved signature
  await runAs(
    adminId,
    () => db.query(`update job_orders set status = 'in_progress' where id = $1`, [jo059Id]),
    true,
  );
  await runAs(
    adminId,
    () =>
      db.query(
        `update job_orders set status = 'completed', verified_signature_data = $2 where id = $1`,
        [jo059Id, validPngSig],
      ),
    true,
  );
  await setAuthUid(db, null);
  const adminCompletedJo059 = (
    await db.query<{ verified_signature_data: string | null }>(
      `select verified_signature_data from job_orders where id = $1`,
      [jo059Id],
    )
  ).rows[0];
  assert.equal(adminCompletedJo059?.verified_signature_data, validWebpSig);

  // Clean up temporary rows and assert 059 migration idempotency
  await db.query(`delete from job_orders where id = $1`, [jo059Id]);
  await db.query(`delete from public.user_signatures where user_id in ($1, $2, $3)`, [
    subUserId,
    mgr1Id,
    adminId,
  ]);
  await setAuthUid(db, null);
  await db.exec(sql59);

  // 27h. Migration 060: Washed bag filter ready-stock SKUs, washing restocks, and transfers
  const sql60 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '060_washed_bag_filter_inventory.sql'),
    'utf8',
  );
  await setAuthUid(db, null);
  await db.exec(sql60);

  const washedSkusRes = await db.query<{ code: string; unit: string; unit_cost: string }>(
    `select code, unit, unit_cost::text
       from consumable_items
      where organization_id = $1
        and code like 'BAG_FILTER_%_WASHED'
      order by sort_order`,
    [orgId],
  );
  assert.deepEqual(
    washedSkusRes.rows.map((r) => [r.code, r.unit, Number(r.unit_cost)]),
    [
      ['BAG_FILTER_5UM_WASHED', 'pcs', 0],
      ['BAG_FILTER_50UM_WASHED', 'pcs', 0],
      ['BAG_FILTER_100UM_WASHED', 'pcs', 0],
      ['BAG_FILTER_150UM_WASHED', 'pcs', 0],
    ],
  );

  // 1. Washing-only log at Pavia Plant (+6 washed 5 um restocked; 0 new deducted)
  const washOnlyActId = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'bag_filter_replacement', $3, 'Pavia Plant',
             '{"micronRating":"5","newCount":0,"washedCount":0,"washedReturnedCount":6}'::jsonb, false)
           returning id`,
          [orgId, subUserId, manilaTodaySql],
        )
      ).rows[0].id,
    true,
  );
  await setAuthUid(db, null);
  const washOnlyMovs = await db.query<{
    code: string;
    site_name: string;
    movement_type: string;
    quantity_delta: string;
  }>(
    `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
      where cm.activity_id = $1
      order by ci.code`,
    [washOnlyActId],
  );
  assert.deepEqual(
    washOnlyMovs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta)]),
    [['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'activity_delivery', 6]],
  );

  // 2. Combined replacement + washing log at Pavia Plant (-2 new, -3 washed, +4 washed restocked)
  const comboBfActId = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'bag_filter_replacement', $3, 'Pavia Plant',
             '{"micronRating":"5","newCount":2,"washedCount":3,"washedReturnedCount":4,"housings":["BF1","BF2"]}'::jsonb, false)
           returning id`,
          [orgId, subUserId, manilaTodaySql],
        )
      ).rows[0].id,
    true,
  );
  await setAuthUid(db, null);
  const comboBfMovs = await db.query<{
    code: string;
    site_name: string;
    movement_type: string;
    quantity_delta: string;
  }>(
    `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
      where cm.activity_id = $1
      order by ci.code, cm.movement_type desc`,
    [comboBfActId],
  );
  assert.deepEqual(
    comboBfMovs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta)]),
    [
      ['BAG_FILTER_5UM', 'Pavia Plant', 'activity_usage', -2],
      ['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'activity_usage', -3],
      ['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'activity_delivery', 4],
    ],
  );

  // 3. Stock transfer of washed filters (Pavia Plant has net 6 - 3 + 4 = 7 ready washed -> transfer 2 to Wakeboard Plant)
  const washedXferActId = await runAs(
    subUserId,
    async () =>
      (
        await db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'stock_transfer', $3, 'Pavia Plant',
             '{"destinationSite":"Wakeboard Plant","items":[{"itemCode":"BAG_FILTER_5UM_WASHED","quantity":2,"packUnit":"pcs"}]}'::jsonb,
             false)
           returning id`,
          [orgId, subUserId, manilaTodaySql],
        )
      ).rows[0].id,
    true,
  );
  await setAuthUid(db, null);
  const washedXferMovs = await db.query<{
    code: string;
    site_name: string;
    movement_type: string;
    quantity_delta: string;
  }>(
    `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
      where cm.activity_id = $1
      order by cm.quantity_delta`,
    [washedXferActId],
  );
  assert.deepEqual(
    washedXferMovs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta)]),
    [
      ['BAG_FILTER_5UM_WASHED', 'Pavia Plant', 'transfer_out', -2],
      ['BAG_FILTER_5UM_WASHED', 'Wakeboard Plant', 'transfer_in', 2],
    ],
  );

  // 4. All-zero replacement + wash submission is rejected
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'bag_filter_replacement', $3, 'Pavia Plant',
             '{"micronRating":"5","newCount":0,"washedCount":0,"washedReturnedCount":0}'::jsonb, false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /requires at least 1/i,
  );

  // Clean up temporary rows and assert 060 migration idempotency
  await setAuthUid(db, null);
  await db.query(`delete from daily_activities where id in ($1, $2, $3)`, [
    washOnlyActId,
    comboBfActId,
    washedXferActId,
  ]);
  await db.exec(sql60);

}
