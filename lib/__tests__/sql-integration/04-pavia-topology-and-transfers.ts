import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function runPaviaChemicalsAndTransfers(ctx: SqlIntegrationContext) {
  const { db, runAs, assertBlockedSql, adminId, mgr1Id, orgId, opId, subUserId } = ctx;
  // 27. Migration 045: PAC & Polymer (Cationic) seeding + Pavia Plant chemical_dosing inventory sync
  const sql45 = fs.readFileSync(path.join(MIGRATIONS_DIR, '045_pac_polymer_consumables.sql'), 'utf8');
  await db.exec(sql45);

  const chemSeedRes = await db.query<{ code: string; name: string; unit: string; low_stock_threshold: string }>(
    `select code, name, unit, low_stock_threshold::text
     from consumable_items
     where organization_id = $1 and code in ('PAC', 'POLYMER_CATIONIC')
     order by sort_order`,
    [orgId],
  );
  assert.deepEqual(
    chemSeedRes.rows.map((r) => [r.code, r.name, r.unit, Number(r.low_stock_threshold)]),
    [
      ['PAC', 'Poly Aluminum Chloride (PAC)', 'kg', 50],
      ['POLYMER_CATIONIC', 'Polymer (Cationic)', 'kg', 25],
    ],
  );

  // Reject chemical_dosing at any non-Pavia site
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chemical_dosing', '2026-12-03', 'Wakeboard Plant', '{"pacAmount":2,"pacUnit":"sacks","pacKg":50}'::jsonb, false)`,
          [orgId, subUserId],
        ),
      ),
    /applicable only at Pavia Plant/i,
  );

  // Reject chemical_dosing when both PAC and Polymer are empty / non-positive
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chemical_dosing', '2026-12-03', 'Pavia Plant', '{}'::jsonb, false)`,
          [orgId, subUserId],
        ),
      ),
    /requires at least one positive quantity/i,
  );

  // Sample chemical_dosing at Pavia Plant (logged by dept head mgr1Id) does NOT deduct real stock
  const sampleChemRes = await runAs(mgr1Id, () =>
    db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'chemical_dosing', '2026-12-03', 'Pavia Plant', '{"pacAmount":2,"pacUnit":"sacks","pacKg":50}'::jsonb, true)
       returning id`,
      [orgId, mgr1Id],
    ),
  );
  const sampleChemMovs = await runAs(mgr1Id, () =>
    db.query(
      `select id from consumable_movements where activity_id = $1`,
      [sampleChemRes.rows[0].id],
    ),
  );
  assert.equal(sampleChemMovs.rows.length, 0);

  // Real chemical_dosing log at Pavia Plant deducts both PAC (2 sacks = 50 kg) and Polymer (10 kg)
  const chemMovs = await runAs(subUserId, async () => {
    const realChemRes = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'chemical_dosing', '2026-12-03', 'Pavia Plant', '{"pacAmount":2,"pacUnit":"sacks","polymerAmount":10,"polymerUnit":"kg"}'::jsonb, false)
       returning id`,
      [orgId, subUserId],
    );
    const realChemId = realChemRes.rows[0].id;
    const movs = await db.query<{ code: string; site_name: string; quantity_delta: string; movement_type: string }>(
      `select ci.code, cm.site_name, cm.quantity_delta::text, cm.movement_type
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
       where cm.activity_id = $1
       order by ci.code`,
      [realChemId],
    );
    await db.query(`delete from daily_activities where id = $1`, [realChemId]);
    const postDel = await db.query(`select id from consumable_movements where activity_id = $1`, [realChemId]);
    assert.equal(postDel.rows.length, 0);
    return movs;
  });
  assert.deepEqual(
    chemMovs.rows.map((r) => [r.code, r.site_name, Number(r.quantity_delta), r.movement_type]),
    [
      ['PAC', 'Pavia Plant', -50, 'activity_usage'],
      ['POLYMER_CATIONIC', 'Pavia Plant', -10, 'activity_usage'],
    ],
  );

  // Re-running 045 migration is idempotent
  await db.exec(sql45);

  // 27b. Migration 046: Bag Filter SKUs, New-only stock deduction (washed = 0), Pavia daily meters & Head/Admin-only cost rates
  const sql46 = fs.readFileSync(path.join(MIGRATIONS_DIR, '046_pavia_plant_ops_and_bag_filters.sql'), 'utf8');
  await db.exec(sql46);

  const bfSeedRes = await db.query<{ code: string; unit: string; unit_cost: string }>(
    `select code, unit, unit_cost::text
     from consumable_items
     where organization_id = $1 and code like 'BAG_FILTER_%'
     order by sort_order`,
    [orgId],
  );
  assert.deepEqual(
    bfSeedRes.rows.map((r) => [r.code, r.unit, Number(r.unit_cost)]),
    [
      ['BAG_FILTER_5UM', 'pcs', 0],
      ['BAG_FILTER_50UM', 'pcs', 0],
      ['BAG_FILTER_100UM', 'pcs', 0],
      ['BAG_FILTER_150UM', 'pcs', 0],
      ['BAG_FILTER_5UM_WASHED', 'pcs', 0],
      ['BAG_FILTER_50UM_WASHED', 'pcs', 0],
      ['BAG_FILTER_100UM_WASHED', 'pcs', 0],
      ['BAG_FILTER_150UM_WASHED', 'pcs', 0],
    ],
  );

  // Bag filter at Pavia Plant: 3 new + 4 washed deducts ONLY -3 pcs from BAG_FILTER_5UM
  const bfMovsPavia = await runAs(subUserId, async () => {
    const bfAct = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'bag_filter_replacement', '2026-12-03', 'Pavia Plant', '{"micronRating":"5","newCount":3,"washedCount":4,"housings":["BF1","BF2"]}'::jsonb, false)
       returning id`,
      [orgId, subUserId],
    );
    const actId = bfAct.rows[0].id;
    const movs = await db.query<{ code: string; site_name: string; quantity_delta: string }>(
      `select ci.code, cm.site_name, cm.quantity_delta::text
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
       where cm.activity_id = $1`,
      [actId],
    );
    await db.query(`delete from daily_activities where id = $1`, [actId]);
    return movs.rows.map((r) => [r.code, r.site_name, Number(r.quantity_delta)]);
  });
  assert.deepEqual(bfMovsPavia, [['BAG_FILTER_5UM', 'Pavia Plant', -3]]);

  // Washed-only replacement at Pavia Plant succeeds with 0 stock movements (no double charge!)
  const bfWashedMovs = await runAs(subUserId, async () => {
    const bfAct = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'bag_filter_replacement', '2026-12-03', 'Pavia Plant', '{"micronRating":"5","newCount":0,"washedCount":5}'::jsonb, false)
       returning id`,
      [orgId, subUserId],
    );
    const actId = bfAct.rows[0].id;
    const movs = await db.query(`select id from consumable_movements where activity_id = $1`, [actId]);
    await db.query(`delete from daily_activities where id = $1`, [actId]);
    return movs.rows;
  });
  assert.equal(bfWashedMovs.length, 0);

  // Well replacement using 100 um deducts -2 pcs from BAG_FILTER_100UM
  const bfWellMovs = await runAs(subUserId, async () => {
    const bfAct = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'bag_filter_replacement', '2026-12-03', 'Well 4 BAR', '{"micronRating":"100","newCount":2,"washedCount":0}'::jsonb, false)
       returning id`,
      [orgId, subUserId],
    );
    const actId = bfAct.rows[0].id;
    const movs = await db.query<{ code: string; site_name: string; quantity_delta: string }>(
      `select ci.code, cm.site_name, cm.quantity_delta::text
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
       where cm.activity_id = $1`,
      [actId],
    );
    await db.query(`delete from daily_activities where id = $1`, [actId]);
    return movs.rows.map((r) => [r.code, r.site_name, Number(r.quantity_delta)]);
  });
  assert.deepEqual(bfWellMovs, [['BAG_FILTER_100UM', 'Well 4 BAR', -2]]);

  // pavia_plant_cost_rates: Heads (note mgr1Id was temporarily set to scheduler at step 15 -> restore to manager first or check with admin/manager!)
  await setAuthUid(db, null);
  await db.query(`update user_profiles set role = 'manager', can_approve = false where id = $1`, [mgr1Id]);

  await runAs(
    mgr1Id,
    async () => {
      const insRate = await db.query<{ id: string }>(
        `insert into pavia_plant_cost_rates (organization_id, effective_date, power_rate_per_kwh, power_meter_multiplier, pac_cost_per_kg)
         values ($1, '2026-12-01', 12.5, 20, 45) returning id`,
        [orgId],
      );
      assert.ok(insRate.rows[0].id);
    },
    true,
  );

  // Operator cannot see or insert cost rates
  await runAs(subUserId, async () => {
    const opReadRates = await db.query(`select id from pavia_plant_cost_rates`);
    assert.equal(opReadRates.rows.length, 0);
  });
  await assertBlockedSql(
    subUserId,
    `insert into pavia_plant_cost_rates (organization_id, effective_date, power_rate_per_kwh) values ($1, '2026-12-02', 9.5)`,
    [orgId],
    'operator insert pavia_plant_cost_rates',
  );

  // pavia_plant_daily_readings: operator inserts & updates unverified, cannot self-verify, locked after manager verifies
  let paviaReadId = '';
  await runAs(
    subUserId,
    async () => {
      const insRead = await db.query<{ id: string }>(
        `insert into pavia_plant_daily_readings (organization_id, reading_date, power_meter_kwh, intake_raw_m3, pre_mmf_m3, distribution_m3, free_water_m3, logged_by)
         values ($1, '2026-12-02', 1000, 5000, 4800, 4300, 200, $2) returning id`,
        [orgId, subUserId],
      );
      paviaReadId = insRead.rows[0].id;
      const updOwn = await db.query(
        `update pavia_plant_daily_readings set free_water_m3 = 210 where id = $1`,
        [paviaReadId],
      );
      assert.equal(updOwn.affectedRows, 1);
    },
    true,
  );

  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `update pavia_plant_daily_readings set verified_by = $2, verified_at = now() where id = $1`,
          [paviaReadId, subUserId],
        ),
      ),
    /verify|row-level security policy/i,
  );

  await runAs(
    mgr1Id,
    async () => {
      const ver = await db.query(
        `update pavia_plant_daily_readings set verified_by = $2, verified_at = now() where id = $1`,
        [paviaReadId, mgr1Id],
      );
      assert.equal(ver.affectedRows, 1);
    },
    true,
  );

  await assertBlockedSql(
    subUserId,
    `update pavia_plant_daily_readings set notes = 'after verify tamper' where id = $1`,
    [paviaReadId],
    'operator edit verified pavia_plant_daily_readings',
  );

  await runAs(
    adminId,
    async () => {
      await db.query(`delete from pavia_plant_daily_readings where id = $1`, [paviaReadId]);
      await db.query(`delete from pavia_plant_cost_rates where organization_id = $1`, [orgId]);
    },
    true,
  );

  // Re-running 046 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql46);

  // 27c. Migration 047: Decoupled pavia_plant_config, diesel_cost_per_l, meter proof photos & equipment snapshot
  const sql47 = fs.readFileSync(path.join(MIGRATIONS_DIR, '047_pavia_plant_overhaul.sql'), 'utf8');
  await db.exec(sql47);

  // Org-seeded config is readable by operator, writable ONLY by Head/Admin
  await runAs(subUserId, async () => {
    const cfgRead = await db.query<{ power_meter_multiplier: string }>(
      `select power_meter_multiplier::text from pavia_plant_config where organization_id = $1`,
      [orgId],
    );
    assert.equal(cfgRead.rows.length, 1);
    assert.equal(Number(cfgRead.rows[0].power_meter_multiplier), 1);
  });
  await assertBlockedSql(
    subUserId,
    `update pavia_plant_config set power_meter_multiplier = 20 where organization_id = $1`,
    [orgId],
    'operator update pavia_plant_config',
  );
  await runAs(
    mgr1Id,
    async () => {
      const updCfg = await db.query<{ power_meter_multiplier: string }>(
        `update pavia_plant_config set power_meter_multiplier = 20 where organization_id = $1 returning power_meter_multiplier::text`,
        [orgId],
      );
      assert.equal(Number(updCfg.rows[0].power_meter_multiplier), 20);
    },
    true,
  );

  // Operator still sees 20x multiplier in pavia_plant_config while pavia_plant_cost_rates remains invisible
  await runAs(subUserId, async () => {
    const opCfg = await db.query<{ power_meter_multiplier: string }>(
      `select power_meter_multiplier::text from pavia_plant_config where organization_id = $1`,
      [orgId],
    );
    assert.equal(Number(opCfg.rows[0].power_meter_multiplier), 20);
  });

  // diesel_cost_per_l on pavia_plant_cost_rates & meter_photo_storage_paths in activity_media_is_referenced()
  await runAs(
    mgr1Id,
    async () => {
      const insRate47 = await db.query<{ diesel_cost_per_l: string }>(
        `insert into pavia_plant_cost_rates (organization_id, effective_date, power_rate_per_kwh, diesel_cost_per_l)
         values ($1, '2026-12-03', 11.5, 62.5) returning diesel_cost_per_l::text`,
        [orgId],
      );
      assert.equal(Number(insRate47.rows[0].diesel_cost_per_l), 62.5);
    },
    true,
  );

  const meterPhotoPath = `${orgId}/2026-12-03/pavia-meter-q1-1.webp`;
  let meterReadId = '';
  await runAs(
    subUserId,
    async () => {
      const insMeter = await db.query<{ id: string }>(
        `insert into pavia_plant_daily_readings (
           organization_id, reading_date, power_meter_kwh, intake_raw_m3, pre_mmf_m3, distribution_m3, free_water_m3,
           meter_photo_urls, meter_photo_storage_paths, product_tank_levels, active_pumps, clarifier_desludging, logged_by
         )
         values (
           $1, '2026-12-03', 1050, 5200, 5000, 4400, 220,
           ARRAY['/api/activities/photo?path=' || $3], ARRAY[$3],
           '{"tank1Pct":80}'::jsonb, '{"preMmfBooster":"main","distBooster":"spare"}'::jsonb, '{"clarifier1Runs":2}'::jsonb, $2
         )
         returning id`,
        [orgId, subUserId, meterPhotoPath],
      );
      meterReadId = insMeter.rows[0].id;
      const refCheck = await db.query<{ referenced: boolean }>(
        `select activity_media_is_referenced($1) as referenced`,
        [meterPhotoPath],
      );
      assert.equal(refCheck.rows[0].referenced, true);
    },
    true,
  );

  await runAs(
    adminId,
    async () => {
      await db.query(`delete from pavia_plant_daily_readings where id = $1`, [meterReadId]);
      await db.query(`delete from pavia_plant_cost_rates where organization_id = $1`, [orgId]);
    },
    true,
  );

  // Re-running 047 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql47);

  // 27d. Migration 048: Chemical & Consumable Stock Transfers (field activity + transfer_group_id)
  const sql48 = fs.readFileSync(path.join(MIGRATIONS_DIR, '048_consumable_stock_transfers.sql'), 'utf8');
  await db.exec(sql48);

  // Same source and destination site is rejected (errcode 22023)
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'stock_transfer', '2026-12-03', 'Pavia Plant', '{"destinationSite":"  pavia plant ","items":[{"itemCode":"CHLORINE_GRAN","quantity":1,"packUnit":"drum_45kg","baseQty":45,"baseUnit":"kg"}]}'::jsonb, false)`,
          [orgId, subUserId],
        ),
      ),
    /must be different/i,
  );

  // Sample stock_transfer creates 0 inventory movements
  await runAs(mgr1Id, async () => {
    const sRes = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'stock_transfer', '2026-12-03', 'Pavia Plant', '{"destinationSite":"Wakeboard Plant","items":[{"itemCode":"CHLORINE_GRAN","quantity":2,"packUnit":"drum_45kg","baseQty":90,"baseUnit":"kg"}]}'::jsonb, true)
       returning id`,
      [orgId, mgr1Id],
    );
    const sMovs = await db.query(`select id from consumable_movements where activity_id = $1`, [sRes.rows[0].id]);
    assert.equal(sMovs.rows.length, 0);
    await db.query(`delete from daily_activities where id = $1`, [sRes.rows[0].id]);
  }, true);

  // Operator logs 2 x 45 kg drums of Chlorine Granules + 4 pcs 5um Bag Filter from Pavia Plant -> Wakeboard Plant
  const xferMovs = await runAs(subUserId, async () => {
    const ins = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values (
         $1, $2, 'stock_transfer', '2026-12-03', 'Pavia Plant',
         '{"destinationSite":"Wakeboard Plant","referenceNo":"XFER-048","vehicleOrPlate":"ABC-1234","items":[{"itemCode":"CHLORINE_GRAN","quantity":2,"packUnit":"drum_45kg","baseQty":90,"baseUnit":"kg"},{"itemCode":"BAG_FILTER_5UM","quantity":4,"packUnit":"pcs","baseQty":4,"baseUnit":"pcs"}]}'::jsonb,
         false
       )
       returning id`,
      [orgId, subUserId],
    );
    const actId = ins.rows[0].id;
    const movs = await db.query<{
      code: string;
      site_name: string;
      movement_type: string;
      quantity_delta: string;
      transfer_group_id: string | null;
      reference_no: string | null;
    }>(
      `select ci.code, cm.site_name, cm.movement_type, cm.quantity_delta::text, cm.transfer_group_id::text, cm.reference_no
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
       where cm.activity_id = $1
       order by ci.code, cm.movement_type`,
      [actId],
    );
    assert.equal(movs.rows.length, 4);
    const grpIds = new Set(movs.rows.map((r) => r.transfer_group_id));
    assert.equal(grpIds.size, 1);
    assert.ok(movs.rows[0].transfer_group_id);

    // Delete activity cascades cleanly to remove all paired transfer movements
    await db.query(`delete from daily_activities where id = $1`, [actId]);
    const postDel = await db.query(`select id from consumable_movements where activity_id = $1`, [actId]);
    assert.equal(postDel.rows.length, 0);
    return movs.rows.map((r) => [r.code, r.site_name, r.movement_type, Number(r.quantity_delta), r.reference_no]);
  });
  assert.deepEqual(xferMovs, [
    ['BAG_FILTER_5UM', 'Wakeboard Plant', 'transfer_in', 4, 'XFER-048'],
    ['BAG_FILTER_5UM', 'Pavia Plant', 'transfer_out', -4, 'XFER-048'],
    ['CHLORINE_GRAN', 'Wakeboard Plant', 'transfer_in', 90, 'XFER-048'],
    ['CHLORINE_GRAN', 'Pavia Plant', 'transfer_out', -90, 'XFER-048'],
  ]);

  // Re-running 048 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql48);

  // 27e. Migration 049: Operator RESTRICT, Transfer Validation + Pack Table, 14-day Backdate & Flagged Revisions
  const sql49 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '049_data_integrity_and_transfer_hardening.sql'),
    'utf8',
  );
  await db.exec(sql49);

  // Deleting an operator with schedule_assignments history MUST fail with ON DELETE RESTRICT (23503)
  await assert.rejects(
    () => runAs(adminId, () => db.query(`delete from operators where id = $1`, [opId]), true),
    /foreign key|restrict|violates/i,
  );
  // An unused operator can still be deleted cleanly
  await runAs(
    adminId,
    async () => {
      const tmpOp = await db.query<{ id: string }>(
        `insert into operators (organization_id, full_name) values ($1, 'Temp Unused Op') returning id`,
        [orgId],
      );
      const delUnused = await db.query(`delete from operators where id = $1`, [tmpOp.rows[0].id]);
      assert.equal(delUnused.affectedRows, 1);
    },
    true,
  );

  // Seed pm_locations & opening PAC stock at Pavia Plant for transfer validation tests
  let openMovId = '';
  await runAs(
    adminId,
    async () => {
      await db.query(
        `insert into pm_locations (organization_id, name, sort_order) values
         ($1, 'Pavia Plant', 1),
         ($1, 'Wakeboard Plant', 2)
         on conflict do nothing`,
        [orgId],
      );
      const pacRow = await db.query<{ id: string }>(
        `select id from consumable_items where organization_id = $1 and code = 'PAC' limit 1`,
        [orgId],
      );
      const insOpen = await db.query<{ id: string }>(
        `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, created_by)
         values ($1, $2, 'Pavia Plant', 'opening_stock', 50, ((now() at time zone 'Asia/Manila')::date)::text::date, $3)
         returning id`,
        [orgId, pacRow.rows[0].id, adminId],
      );
      openMovId = insOpen.rows[0].id;
    },
    true,
  );

  const manilaDateRes = await db.query<{ today: string; old_date: string }>(
    `select
       to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD') as today,
       to_char(((now() at time zone 'Asia/Manila')::date - 20), 'YYYY-MM-DD') as old_date`,
  );
  const manilaTodaySql = manilaDateRes.rows[0].today;
  const oldBackdateSql = manilaDateRes.rows[0].old_date;

  // Unknown typo site ("Pavai Plnat") rejected
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'stock_transfer', $3, 'Pavia Plant', '{"destinationSite":"Pavai Plnat","items":[{"itemCode":"PAC","quantity":1,"packUnit":"sack_25kg","baseQty":25}]}'::jsonb, false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /Unknown transfer destination site/i,
  );

  // Overdraft transfer (99,999 kg with only 50 kg available) rejected
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'stock_transfer', $3, 'Pavia Plant', '{"destinationSite":"Wakeboard Plant","items":[{"itemCode":"PAC","quantity":99999,"packUnit":"kg","baseQty":99999}]}'::jsonb, false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /Insufficient stock/i,
  );

  // Client spoofed baseQty=5000 with quantity=1 & packUnit='sack_25kg' computes exact server 25 kg
  const serverComputedMovs = await runAs(subUserId, async () => {
    const ins = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'stock_transfer', $3, '  pavia plant ', '{"destinationSite":"wakeboard   plant","items":[{"itemCode":"PAC","quantity":1,"packUnit":"sack_25kg","baseQty":5000}]}'::jsonb, false)
       returning id`,
      [orgId, subUserId, manilaTodaySql],
    );
    const actId = ins.rows[0].id;
    const movs = await db.query<{ site_name: string; movement_type: string; quantity_delta: string }>(
      `select site_name, movement_type, quantity_delta::text
       from consumable_movements
       where activity_id = $1
       order by movement_type`,
      [actId],
    );
    await db.query(`delete from daily_activities where id = $1`, [actId]);
    return movs.rows.map((r) => [r.site_name, r.movement_type, Number(r.quantity_delta)]);
  });
  assert.deepEqual(serverComputedMovs, [
    ['Wakeboard Plant', 'transfer_in', 25],
    ['Pavia Plant', 'transfer_out', -25],
  ]);

  // 14-day backdate limit: operator cannot insert activity_date 20 days ago
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chemical_dosing', $3, 'Pavia Plant', '{"pacAmount":1,"pacUnit":"sacks"}'::jsonb, false)`,
          [orgId, subUserId, oldBackdateSql],
        ),
      ),
    /within the last 14 days/i,
  );

  // Flagged log resubmission captures immutable revision snapshot in daily_activity_revisions
  let revActId = '';
  await runAs(
    subUserId,
    async () => {
      const ins = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, notes, details, status, is_sample)
         values ($1, $2, 'chemical_dosing', $3, 'Pavia Plant', 'First entry', '{"pacAmount":1,"pacUnit":"sacks"}'::jsonb, 'submitted', false)
         returning id`,
        [orgId, subUserId, manilaTodaySql],
      );
      revActId = ins.rows[0].id;
    },
    true,
  );

  await runAs(
    mgr1Id,
    async () => {
      await db.query(
        `update daily_activities
         set status = 'flagged', verified_by = $2, verified_at = now(), review_note = 'Recount PAC sacks'
         where id = $1`,
        [revActId, mgr1Id],
      );
    },
    true,
  );

  await runAs(
    subUserId,
    async () => {
      const upd = await db.query<{ revision_count: number; resubmitted_at: string | null }>(
        `update daily_activities
         set status = 'submitted', notes = 'Corrected entry', details = '{"pacAmount":2,"pacUnit":"sacks"}'::jsonb
         where id = $1
         returning revision_count, resubmitted_at::text`,
        [revActId],
      );
      assert.equal(upd.rows[0].revision_count, 1);
      assert.ok(upd.rows[0].resubmitted_at);

      const revs = await db.query<{
        revision_no: number;
        previous_status: string;
        previous_review_note: string | null;
        previous_notes: string | null;
        previous_details: { pacAmount?: number };
      }>(
        `select revision_no, previous_status, previous_review_note, previous_notes, previous_details
         from daily_activity_revisions
         where activity_id = $1`,
        [revActId],
      );
      assert.equal(revs.rows.length, 1);
      assert.equal(revs.rows[0].revision_no, 1);
      assert.equal(revs.rows[0].previous_status, 'flagged');
      assert.equal(revs.rows[0].previous_review_note, 'Recount PAC sacks');
      assert.equal(revs.rows[0].previous_notes, 'First entry');
      assert.equal(revs.rows[0].previous_details.pacAmount, 1);
    },
    true,
  );

  await runAs(
    adminId,
    async () => {
      await db.query(`delete from daily_activities where id = $1`, [revActId]);
      if (openMovId) await db.query(`delete from consumable_movements where id = $1`, [openMovId]);
      await db.query(
        `delete from pm_locations where organization_id = $1 and name in ('Pavia Plant', 'Wakeboard Plant')`,
        [orgId],
      );
    },
    true,
  );

  // Re-running 049 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql49);


  ctx.manilaTodaySql = manilaTodaySql;
}

export async function runSiteTopologyAndHierarchy(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, mgr1Id, orgId, subUserId, subOpId, schedUserId, manilaTodaySql } = ctx;
  // 27f. Migration 050: BPWI Service Areas & Site Topology + Wakeboard Sub-Assets + Chlorine DPD Reagent
  const sql50 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '050_service_areas_and_site_topology.sql'),
    'utf8',
  );
  await db.exec(sql50);

  await setAuthUid(db, null);
  await db.query(`select seed_bpwi_site_topology($1), seed_default_consumables($1)`, [orgId]);

  const topoCheck = await runAs(
    adminId,
    () =>
      db.query<{ name: string; area_code: string | null; site_type: string; inventory_site_name: string | null; is_active: boolean }>(
        `select name, area_code, site_type, inventory_site_name, is_active
         from pm_locations
         where organization_id = $1
           and name in (
             'Pavia Plant', 'Wakeboard Plant', 'Wakeboard Well 1', 'Wakeboard Well 2', 'Wakeboard Channel',
             'BAR Well 1', 'PRR Well 1', 'PR2 Well 5', 'DHP Tank 1', 'DHP Court', 'DHP Bulk Meter',
             'LEG Bulk Water Supply', 'LEG Tank 1', 'LEG Well 2'
           )
         order by name`,
        [orgId],
      ),
    true,
  );
  assert.equal(topoCheck.rows.length, 14);
  const legWell2 = topoCheck.rows.find((r) => r.name === 'LEG Well 2');
  assert.equal(legWell2?.is_active, false);
  const wbWell1 = topoCheck.rows.find((r) => r.name === 'Wakeboard Well 1');
  assert.equal(wbWell1?.inventory_site_name, 'Wakeboard Plant');

  const reagentPack = await db.query<{ factor: string }>(
    `select factor::text from consumable_pack_sizes where item_code = 'CHLORINE_REAGENT' and pack_unit = 'box_100'`,
  );
  assert.equal(Number(reagentPack.rows[0]?.factor), 100);

  // Chlorine refill logged against Wakeboard Well 1 deducts inventory from Wakeboard Plant
  const wbConsolidated = await runAs(subUserId, async () => {
    const ins = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
       values ($1, $2, 'chlorine_refill', $3, 'Wakeboard Well 1', '{"chemicalType":"Calcium Hypochlorite 70% (granules)","amountAdded":10,"amountUnit":"kg"}'::jsonb, false)
       returning id`,
      [orgId, subUserId, manilaTodaySql],
    );
    const mov = await db.query<{ site_name: string; quantity_delta: string }>(
      `select site_name, quantity_delta::text from consumable_movements where activity_id = $1`,
      [ins.rows[0].id],
    );
    await db.query(`delete from daily_activities where id = $1`, [ins.rows[0].id]);
    return mov.rows[0];
  });
  assert.equal(wbConsolidated.site_name, 'Wakeboard Plant');
  assert.equal(Number(wbConsolidated.quantity_delta), -10);

  // Re-running 050 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql50);

  // 27g. Migration 051: Server-side activity-site validation & admin merge_pm_location RPC
  const sql51 = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '051_activity_site_validation_and_location_merge.sql'),
    'utf8',
  );
  await db.exec(sql51);

  // Mismatched well_pull_out & flushing against Tank, plus inactive LEG Well 2, plus non-admin merge_pm_location must be rejected
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
           values ($1, $2, 'well_pull_out', $3, 'LEG Tank 1', false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /requires a Well site/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
           values ($1, $2, 'flushing', $3, 'LEG Tank 1', false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /Flushing requires a Phase, Village, Site, or Well/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
           values ($1, $2, 'pump_monitoring', $3, 'LEG Well 2', false)`,
          [orgId, subUserId, manilaTodaySql],
        ),
      ),
    /inactive/i,
  );
  await assert.rejects(
    () =>
      runAs(subUserId, () =>
        db.query(
          `select merge_pm_location($1::uuid, $2::uuid)`,
          ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'],
        ),
      ),
    /Only admins can merge/i,
  );

  await runAs(subUserId, async () => {
    // Valid combinations succeed
    const validIds = await db.query<{ id: string }>(
      `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
       values
         ($1, $2, 'well_pull_out', $3, 'Wakeboard Well 1', false),
         ($1, $2, 'flushing', $3, 'BAR Phase 1', false)
       returning id`,
      [orgId, subUserId, manilaTodaySql],
    );
    assert.equal(validIds.rows.length, 2);
    for (const r of validIds.rows) {
      await db.query(`delete from daily_activities where id = $1`, [r.id]);
    }
  });

  // Admin merges legacy 'Well 1 BAR' into canonical 'BAR Well 1' across all referencing tables
  await setAuthUid(db, null);
  const legPmSeed = await db.query<{ id: string }>(
    `insert into pm_tasks (organization_id, activity_type, title, locations, scheduled_date, status)
     values ($1, 'PULL', 'Legacy Pump Pull', array['Well 1 BAR', 'BAR Well 1'], $2, 'planned')
     returning id`,
    [orgId, manilaTodaySql],
  );
  const legPmId = legPmSeed.rows[0].id;

  const mergeResult = await runAs(
    adminId,
    async () => {
      const legacyLoc = await db.query<{ id: string }>(
        `insert into pm_locations (organization_id, name, sort_order, site_type)
         values ($1, 'Well 1 BAR', 99, 'well')
         on conflict (organization_id, lower(trim(name))) do update set name = excluded.name
         returning id`,
        [orgId],
      );
      const canonLoc = await db.query<{ id: string }>(
        `select id from pm_locations where organization_id = $1 and lower(trim(name)) = 'bar well 1' limit 1`,
        [orgId],
      );
      const legAct = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, is_sample)
         values ($1, $2, 'well_pull_out', $3, 'Well 1 BAR', false)
         returning id`,
        [orgId, adminId, manilaTodaySql],
      );
      const pacItem = await db.query<{ id: string }>(
        `select id from consumable_items where organization_id = $1 and code = 'CHLORINE_GRAN' limit 1`,
        [orgId],
      );
      const legMov = await db.query<{ id: string }>(
        `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, created_by)
         values ($1, $2, 'Well 1 BAR', 'opening_stock', 25, $3, $4)
         returning id`,
        [orgId, pacItem.rows[0].id, manilaTodaySql, adminId],
      );

      const rpcRes = await db.query<{ merge_pm_location: { source_name: string; target_name: string; activities_updated: number; pm_tasks_updated: number; movements_updated: number } }>(
        `select merge_pm_location($1::uuid, $2::uuid)`,
        [legacyLoc.rows[0].id, canonLoc.rows[0].id],
      );

      const actAfter = await db.query<{ site_or_well: string }>(`select site_or_well from daily_activities where id = $1`, [legAct.rows[0].id]);
      const movAfter = await db.query<{ site_name: string }>(`select site_name from consumable_movements where id = $1`, [legMov.rows[0].id]);
      const srcStillExists = await db.query<{ id: string }>(`select id from pm_locations where id = $1`, [legacyLoc.rows[0].id]);

      // Cleanup activity/movement test records
      await db.query(`delete from daily_activities where id = $1`, [legAct.rows[0].id]);
      await db.query(`delete from consumable_movements where id = $1`, [legMov.rows[0].id]);

      return {
        rpc: rpcRes.rows[0].merge_pm_location,
        actSite: actAfter.rows[0]?.site_or_well,
        movSite: movAfter.rows[0]?.site_name,
        srcCount: srcStillExists.rows.length,
      };
    },
    true,
  );
  await setAuthUid(db, null);
  const pmAfter = await db.query<{ locations: string[] }>(`select locations from pm_tasks where id = $1`, [legPmId]);
  await db.query(`delete from pm_tasks where id = $1`, [legPmId]);

  assert.equal(mergeResult.rpc.source_name, 'Well 1 BAR');
  assert.equal(mergeResult.rpc.target_name, 'BAR Well 1');
  assert.equal(mergeResult.rpc.activities_updated, 1);
  assert.equal(mergeResult.rpc.pm_tasks_updated, 1);
  assert.equal(mergeResult.rpc.movements_updated, 1);
  assert.equal(mergeResult.actSite, 'BAR Well 1');
  assert.deepEqual(pmAfter.rows[0]?.locations, ['BAR Well 1']);
  assert.equal(mergeResult.movSite, 'BAR Well 1');
  assert.equal(mergeResult.srcCount, 0);

  // Re-running 051 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql51);

  // 27d. Migration 052: Schedulers and department heads can undo their own recent verification (<= 10m)
  const sql52 = fs.readFileSync(path.join(MIGRATIONS_DIR, '052_allow_self_verification_undo.sql'), 'utf8');
  await setAuthUid(db, null);
  await db.exec(sql52);

  const undoActIdRes = await runAs(
    subUserId,
    async () =>
      db.query<{ id: string }>(
        `insert into daily_activities (organization_id, activity_date, logged_by, lead_operator_id, activity_type, status, is_sample)
         values ($1, $2, $3, $4, 'pump_monitoring', 'submitted', false)
         returning id`,
        [orgId, manilaTodaySql, subUserId, subOpId],
      ),
    true,
  );
  const undoActId = undoActIdRes.rows[0].id;

  // Scheduler verifies then immediately undoes back to submitted
  await runAs(
    schedUserId,
    async () => {
      const ver = await db.query(
        `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), review_note = null where id = $1`,
        [undoActId, schedUserId],
      );
      assert.equal(ver.affectedRows, 1, 'scheduler verifies log');
      const undo = await db.query(
        `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
        [undoActId],
      );
      assert.equal(undo.affectedRows, 1, 'scheduler can undo own recent verification');
    },
    true,
  );

  // Manager verifies then immediately undoes back to submitted
  await runAs(
    mgr1Id,
    async () => {
      const ver = await db.query(
        `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), review_note = null where id = $1`,
        [undoActId, mgr1Id],
      );
      assert.equal(ver.affectedRows, 1, 'manager verifies log');
      const undo = await db.query(
        `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
        [undoActId],
      );
      assert.equal(undo.affectedRows, 1, 'manager can undo own recent verification');
    },
    true,
  );

  // Verify again as manager, then assert another reviewer (scheduler) cannot undo it
  await runAs(
    mgr1Id,
    () =>
      db.query(
        `update daily_activities set status = 'verified', verified_by = $2, verified_at = now(), review_note = null where id = $1`,
        [undoActId, mgr1Id],
      ),
    true,
  );
  await assert.rejects(
    () =>
      runAs(schedUserId, () =>
        db.query(
          `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
          [undoActId],
        ),
      ),
    /may only verify or flag/i,
    'scheduler must not undo a verification performed by another reviewer',
  );

  // Cannot undo to submitted while keeping verified_by / verified_at or demoting to draft
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `update daily_activities set status = 'submitted' where id = $1`,
          [undoActId],
        ),
      ),
    /may only verify or flag/i,
    'manager must clear verified_by/verified_at when undoing verification',
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `update daily_activities set status = 'draft', verified_by = null, verified_at = null where id = $1`,
          [undoActId],
        ),
      ),
    /may only verify or flag/i,
    'reviewer must not demote verified log to draft',
  );

  // Backdate verification > 10m as superuser and assert own undo is rejected
  await setAuthUid(db, null);
  await db.query(
    `update daily_activities
     set verified_at = now() - interval '15 minutes',
         updated_at = now() - interval '15 minutes'
     where id = $1`,
    [undoActId],
  );
  await assert.rejects(
    () =>
      runAs(mgr1Id, () =>
        db.query(
          `update daily_activities set status = 'submitted', verified_by = null, verified_at = null, review_note = null where id = $1`,
          [undoActId],
        ),
      ),
    /may only verify or flag/i,
    'manager cannot undo verification after the 10-minute window',
  );

  await setAuthUid(db, null);
  await db.query(`delete from daily_activities where id = $1`, [undoActId]);
  // Re-running 052 migration is idempotent
  await db.exec(sql52);

  // 27e. Migration 053: Hierarchy (parent_id), pumphouses, multi-tank children, & parent stock rollup
  const sql53 = fs.readFileSync(path.join(MIGRATIONS_DIR, '053_site_hierarchy_and_topology_alignment.sql'), 'utf8');
  await setAuthUid(db, null);
  await db.exec(sql53);

  const locs53 = await db.query<{
    id: string;
    name: string;
    parent_id: string | null;
    area_code: string | null;
    site_type: string;
    tank_type: string;
    network_group: string | null;
    is_active: boolean;
  }>(
    `select id, name, parent_id, area_code, site_type, tank_type, network_group, is_active
     from pm_locations
     where organization_id = $1`,
    [orgId],
  );
  const byName53 = new Map(locs53.rows.map((r) => [r.name, r]));

  // Treatment plants have area_code = null (never 'PLANT')
  assert.equal(byName53.get('Pavia Plant')?.area_code, null);
  assert.equal(byName53.get('Wakeboard Plant')?.area_code, null);
  // Wakeboard sub-assets are children of Wakeboard Plant
  const wbPlantId = byName53.get('Wakeboard Plant')?.id;
  assert.ok(wbPlantId);
  assert.equal(byName53.get('Wakeboard Well 1')?.parent_id, wbPlantId);
  assert.equal(byName53.get('Wakeboard Well 2')?.parent_id, wbPlantId);
  assert.equal(byName53.get('Wakeboard Channel')?.parent_id, wbPlantId);

  // BAR Well 1 has Pumphouse + EWT children
  const barW1Id = byName53.get('BAR Well 1')?.id;
  assert.ok(barW1Id);
  assert.equal(byName53.get('BAR Well 1 Pumphouse')?.parent_id, barW1Id);
  assert.equal(byName53.get('BAR Well 1 Pumphouse')?.site_type, 'pumphouse');
  assert.equal(byName53.get('BAR Well 1 EWT')?.parent_id, barW1Id);

  // PRR Well 1 has Pumphouse + Ground Tank + Water Tank; Wells 2-4 + Pumphouse are inactive
  const prrW1Id = byName53.get('PRR Well 1')?.id;
  assert.ok(prrW1Id);
  assert.equal(byName53.get('PRR Well 1 Pumphouse')?.parent_id, prrW1Id);
  assert.equal(byName53.get('PRR Well 1 Ground Tank')?.parent_id, prrW1Id);
  assert.equal(byName53.get('PRR Well 1 Ground Tank')?.tank_type, 'ground');
  assert.equal(byName53.get('PRR Well 1 Water Tank')?.parent_id, prrW1Id);
  assert.equal(byName53.get('PRR Well 1 Water Tank')?.tank_type, 'water_tank');
  assert.equal(byName53.get('PRR Well 2')?.is_active, false);
  assert.equal(byName53.get('PRR Well 3')?.is_active, false);
  assert.equal(byName53.get('PRR Well 4')?.is_active, false);
  assert.equal(byName53.get('PRR Wells 2–4 Pumphouse')?.is_active, false);
  assert.equal(byName53.get('PRR Wells 2–4 Pumphouse')?.site_type, 'pumphouse');

  // PR2 Well 6 has Pumphouse + EWT + Water Tank
  const pr2W6Id = byName53.get('PR2 Well 6')?.id;
  assert.ok(pr2W6Id);
  assert.equal(byName53.get('PR2 Well 6 Pumphouse')?.parent_id, pr2W6Id);
  assert.equal(byName53.get('PR2 Well 6 EWT')?.parent_id, pr2W6Id);
  assert.equal(byName53.get('PR2 Well 6 Water Tank')?.parent_id, pr2W6Id);

  // DHP Entrance parents DHP Tank 1; DHP Bulk Meter active; DHP Court Pumphouse inactive
  const dhpEntId = byName53.get('DHP Entrance')?.id;
  assert.ok(dhpEntId);
  assert.equal(byName53.get('DHP Tank 1')?.parent_id, dhpEntId);
  assert.equal(byName53.get('DHP Bulk Meter')?.is_active, true);
  assert.equal(byName53.get('DHP Court Ground Tank')?.is_active, true);
  assert.equal(byName53.get('DHP Court Pumphouse')?.is_active, false);
  assert.equal(byName53.get('LEG Well 2')?.is_active, false);

  // Hierarchy cycle/self-parent guard + 'PLANT' normalization
  await assert.rejects(
    () => db.query(`update pm_locations set parent_id = id where id = $1`, [barW1Id]),
    /own parent facility/i,
  );
  await assert.rejects(
    () => db.query(`update pm_locations set parent_id = $2 where id = $1`, [barW1Id, byName53.get('BAR Well 1 Pumphouse')!.id]),
    /Circular site hierarchy/i,
  );

  // Chlorine refill logged against BAR Well 1 Pumphouse rolls stock up to parent BAR Well 1
  let phActId = '';
  await runAs(
    subUserId,
    async () => {
      const res = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'chlorine_refill', $3, 'BAR Well 1 Pumphouse', '{"chemicalType":"Calcium Hypochlorite 70%","amountAdded":5,"amountUnit":"kg"}'::jsonb, false)
         returning id`,
        [orgId, subUserId, manilaTodaySql],
      );
      phActId = res.rows[0].id;
    },
    true,
  );
  await setAuthUid(db, null);
  const rolledUpMov = await db.query<{ site_name: string; quantity_delta: string }>(
    `select site_name, quantity_delta::text from consumable_movements where activity_id = $1`,
    [phActId],
  );
  assert.equal(rolledUpMov.rows[0]?.site_name, 'BAR Well 1');
  assert.equal(Number(rolledUpMov.rows[0]?.quantity_delta), -5);
  await db.query(`delete from daily_activities where id = $1`, [phActId]);

  // Re-running 053 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql53);

  // 27b. 054 Pavia Plant PFD process units hierarchy, tank_cleaning support & parent stock rollup
  const sql54 = fs.readFileSync(path.join(MIGRATIONS_DIR, '054_pavia_plant_process_units.sql'), 'utf8');
  await setAuthUid(db, null);
  await db.exec(sql54);

  const locs54 = await db.query<{
    id: string;
    name: string;
    parent_id: string | null;
    area_code: string | null;
    site_type: string;
    tank_type: string;
    is_active: boolean;
  }>(
    `select id, name, parent_id, area_code, site_type, tank_type, is_active from pm_locations where organization_id = $1`,
    [orgId],
  );
  const byName54 = new Map(locs54.rows.map((r) => [r.name, r]));
  const paviaPlantId = byName54.get('Pavia Plant')?.id;
  assert.ok(paviaPlantId);
  assert.equal(byName54.get('Pavia Plant')?.area_code, null);

  const expectedPaviaChildren: Array<[string, string, string]> = [
    ['Pavia Plant Floc Tank 1', 'sedimentation', 'sedimentation'],
    ['Pavia Plant Floc Tank 2', 'sedimentation', 'sedimentation'],
    ['Pavia Plant Floc Tank 3', 'sedimentation', 'sedimentation'],
    ['Pavia Plant Clarifier 1', 'sedimentation', 'sedimentation'],
    ['Pavia Plant Clarifier 2', 'sedimentation', 'sedimentation'],
    ['Pavia Plant Settling Tank 1', 'sedimentation', 'sedimentation'],
    ['Pavia Plant Settling Tank 2', 'sedimentation', 'sedimentation'],
    ['Pavia Plant Product Tank 1', 'tank', 'water_tank'],
    ['Pavia Plant Product Tank 2', 'tank', 'water_tank'],
    ['Pavia Plant Product Tank 3', 'tank', 'water_tank'],
    ['Pavia Plant Product Tank 4', 'tank', 'water_tank'],
  ];
  for (const [childName, expectedSiteType, expectedTankType] of expectedPaviaChildren) {
    const row = byName54.get(childName);
    assert.ok(row, `Expected Pavia Plant child unit "${childName}"`);
    assert.equal(row.parent_id, paviaPlantId);
    assert.equal(row.area_code, null);
    assert.equal(row.site_type, expectedSiteType);
    assert.equal(row.tank_type, expectedTankType);
    assert.equal(row.is_active, true);
  }

  // tank_cleaning succeeds on Clarifier 1 & Product Tank 1; chemical_dosing is rejected on child floc tank
  let paviaClarifierActId = '';
  await runAs(
    subUserId,
    async () => {
      const res = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'tank_cleaning', $3, 'Pavia Plant Clarifier 1', '{}'::jsonb, false)
         returning id`,
        [orgId, subUserId, manilaTodaySql],
      );
      paviaClarifierActId = res.rows[0].id;
      await assert.rejects(
        () =>
          db.query(
            `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
             values ($1, $2, 'chemical_dosing', $3, 'Pavia Plant Floc Tank 1', '{"pacAmount":1,"pacUnit":"sacks"}'::jsonb, false)`,
            [orgId, subUserId, manilaTodaySql],
          ),
        /only be logged at Pavia Plant/i,
      );
    },
    true,
  );

  // chlorine_refill logged against Pavia Plant Product Tank 1 rolls stock up to Pavia Plant
  let paviaTankClActId = '';
  await runAs(
    subUserId,
    async () => {
      const res = await db.query<{ id: string }>(
        `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
         values ($1, $2, 'chlorine_refill', $3, 'Pavia Plant Product Tank 1', '{"chemicalType":"Calcium Hypochlorite 70%","amountAdded":4,"amountUnit":"kg"}'::jsonb, false)
         returning id`,
        [orgId, subUserId, manilaTodaySql],
      );
      paviaTankClActId = res.rows[0].id;
    },
    true,
  );
  await setAuthUid(db, null);
  const paviaRolledUpMov = await db.query<{ site_name: string; quantity_delta: string }>(
    `select site_name, quantity_delta::text from consumable_movements where activity_id = $1`,
    [paviaTankClActId],
  );
  assert.equal(paviaRolledUpMov.rows[0]?.site_name, 'Pavia Plant');
  assert.equal(Number(paviaRolledUpMov.rows[0]?.quantity_delta), -4);
  await db.query(`delete from daily_activities where id in ($1, $2)`, [paviaClarifierActId, paviaTankClActId]);

  // Re-running 054 migration is idempotent
  await setAuthUid(db, null);
  await db.exec(sql54);

}
