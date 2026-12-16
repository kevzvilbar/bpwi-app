import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function runConsumableMovementNotes(ctx: SqlIntegrationContext) {
  const { db, runAs, adminId, orgId, subUserId, manilaTodaySql } = ctx;

  // Ensure Pavia Plant & Wakeboard Plant exist in pm_locations
  await setAuthUid(db, null);
  await db.query(
    `insert into pm_locations (organization_id, name, site_type, is_active)
     values ($1, 'Pavia Plant', 'plant', true), ($1, 'Wakeboard Plant', 'plant', true)
     on conflict do nothing`,
    [orgId],
  );

  // 1. Bag Filter Replacement with housings BF1, BF2 (new only) -> omits Washed: 0, includes housings & µm
  const bfNewId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'bag_filter_replacement', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({
              micronRating: '5',
              newCount: 2,
              washedCount: 0,
              washedReturnedCount: 0,
              housings: ['bf1', 'BF2', 'bf1'],
            }),
          ],
        ),
      true,
    )
  ).rows[0].id;

  await setAuthUid(db, null);
  const bfNewMovs = await db.query<{ code: string; movement_type: string; quantity_delta: string; notes: string }>(
    `select ci.code, cm.movement_type, cm.quantity_delta::text, cm.notes
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
      where cm.activity_id = $1`,
    [bfNewId],
  );
  assert.equal(bfNewMovs.rows.length, 1);
  assert.equal(bfNewMovs.rows[0].code, 'BAG_FILTER_5UM');
  assert.equal(bfNewMovs.rows[0].notes, 'Bag Filter Replacement · BF1, BF2 (5 µm · 2 new)');

  // 2. Bag Filter mixed new + washed installed + washed restocked with housingNote
  const bfMixId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'bag_filter_replacement', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({
              micronRating: '5',
              newCount: 1,
              washedCount: 2,
              washedReturnedCount: 3,
              housings: ['BF4', 'BF5'],
              housingNote: 'MMF 2',
            }),
          ],
        ),
      true,
    )
  ).rows[0].id;

  await setAuthUid(db, null);
  const bfMixMovs = await db.query<{ code: string; movement_type: string; notes: string }>(
    `select ci.code, cm.movement_type, cm.notes
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
      where cm.activity_id = $1
      order by ci.code, cm.movement_type`,
    [bfMixId],
  );
  assert.equal(bfMixMovs.rows.length, 3);
  assert.equal(
    bfMixMovs.rows.find((r) => r.code === 'BAG_FILTER_5UM')?.notes,
    'Bag Filter Replacement · BF4, BF5 · MMF 2 (5 µm · 1 new, 2 washed)',
  );
  assert.equal(
    bfMixMovs.rows.find((r) => r.code === 'BAG_FILTER_5UM_WASHED' && r.movement_type === 'activity_usage')?.notes,
    'Bag Filter Replacement · BF4, BF5 · MMF 2 (5 µm · 2 washed, 1 new)',
  );
  assert.equal(
    bfMixMovs.rows.find((r) => r.code === 'BAG_FILTER_5UM_WASHED' && r.movement_type === 'activity_delivery')?.notes,
    'Bag Filter Washing · BF4, BF5 · MMF 2 (5 µm · +3 restocked)',
  );

  // 3. Chlorine Refill: Raw, Product, Both (with split), Direct Manual + DPD reagent note
  const chlBothId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({
              chlorinationPoint: 'both',
              chemicalType: 'Calcium Hypochlorite 70% (granules)',
              amountAdded: 3,
              amountUnit: 'kg',
              rawAmountAdded: 1,
              productAmountAdded: 2,
              chlorineResidual: 0.6,
              chlorineReagentSachets: 2,
            }),
          ],
        ),
      true,
    )
  ).rows[0].id;

  await setAuthUid(db, null);
  const chlBothMovs = await db.query<{ code: string; notes: string }>(
    `select ci.code, cm.notes
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
      where cm.activity_id = $1`,
    [chlBothId],
  );
  assert.equal(
    chlBothMovs.rows.find((r) => r.code === 'CHLORINE_GRAN')?.notes,
    'Chlorine Refill · Raw & Product (Raw: 1 kg, Product: 2 kg)',
  );
  assert.equal(
    chlBothMovs.rows.find((r) => r.code === 'CHLORINE_REAGENT')?.notes,
    'DPD Test · Chlorine Refill · Raw & Product (Cl₂: 0.6 mg/L)',
  );

  const chlDirectId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chlorine_refill', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({
              dosingMethod: 'direct_manual',
              directTarget: 'Channel Tank',
              manualDosingReason: 'Shock chlorination',
              chemicalType: 'Calcium Hypochlorite 70% (granules)',
              amountAdded: 70,
              amountUnit: 'kg',
            }),
          ],
        ),
      true,
    )
  ).rows[0].id;

  await setAuthUid(db, null);
  const chlDirectNote = (
    await db.query<{ notes: string }>(`select notes from consumable_movements where activity_id = $1`, [chlDirectId])
  ).rows[0].notes;
  assert.equal(chlDirectNote, 'Direct Chlorination · Channel Tank · Shock chlorination');

  // 4. Chemical Dosing: PAC in sacks & Polymer in grams
  const chemId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'chemical_dosing', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({ pacAmount: 2, pacUnit: 'sacks', polymerAmount: 500, polymerUnit: 'g' }),
          ],
        ),
      true,
    )
  ).rows[0].id;

  await setAuthUid(db, null);
  const chemMovs = await db.query<{ code: string; notes: string }>(
    `select ci.code, cm.notes
       from consumable_movements cm
       join consumable_items ci on ci.id = cm.item_id
      where cm.activity_id = $1`,
    [chemId],
  );
  assert.equal(chemMovs.rows.find((r) => r.code === 'PAC')?.notes, 'PAC Dosing · 2 sacks');
  assert.equal(chemMovs.rows.find((r) => r.code === 'POLYMER_CATIONIC')?.notes, 'Polymer Dosing · 500 g');

  // 5. Water Sampling DPD reagent note
  const wsId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'water_sampling', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({ samplePoint: 'Product Tap', chlorineResidual: 0.5, chlorineReagentSachets: 1 }),
          ],
        ),
      true,
    )
  ).rows[0].id;
  await setAuthUid(db, null);
  assert.equal(
    (await db.query<{ notes: string }>(`select notes from consumable_movements where activity_id = $1`, [wsId])).rows[0].notes,
    'DPD Test · Water Sampling · Product Tap (Cl₂: 0.5 mg/L)',
  );

  // 6. Genset Fuel Purchase & Stock Transfer (with pack label & directional arrows)
  const fuelPurchId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'genset_fuel_purchase', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({
              fuelType: 'Diesel',
              litersPurchased: 200,
              supplierStation: 'Petron Pavia',
              containerDescription: '1 drum',
              receiptNumber: 'OR-089',
            }),
          ],
        ),
      true,
    )
  ).rows[0].id;
  await setAuthUid(db, null);
  assert.equal(
    (await db.query<{ notes: string }>(`select notes from consumable_movements where activity_id = $1`, [fuelPurchId])).rows[0].notes,
    'Fuel Purchase · Petron Pavia · 1 drum',
  );

  const chlGranItemId = (
    await db.query<{ id: string }>(
      `select id from consumable_items where organization_id = $1 and code = 'CHLORINE_GRAN'`,
      [orgId],
    )
  ).rows[0].id;
  const seedStockId = (
    await db.query<{ id: string }>(
      `insert into consumable_movements (organization_id, item_id, site_name, movement_type, quantity_delta, movement_date, notes, created_by)
       values ($1, $2, 'Pavia Plant', 'opening_stock', 200, '${manilaTodaySql}', 'Manual seed for 089 transfer test', $3)
       returning id`,
      [orgId, chlGranItemId, adminId],
    )
  ).rows[0].id;

  const transferId = (
    await runAs(
      subUserId,
      () =>
        db.query<{ id: string }>(
          `insert into daily_activities (organization_id, logged_by, activity_type, activity_date, site_or_well, details, is_sample)
           values ($1, $2, 'stock_transfer', '${manilaTodaySql}', 'Pavia Plant', $3::jsonb, false)
           returning id`,
          [
            orgId,
            subUserId,
            JSON.stringify({
              sourceSite: 'Pavia Plant',
              destinationSite: 'Wakeboard Plant',
              vehicleOrPlate: 'ABC-123',
              driverOrCourier: 'Juan',
              items: [{ itemCode: 'CHLORINE_GRAN', quantity: 2, packUnit: 'drum_45kg' }],
            }),
          ],
        ),
      true,
    )
  ).rows[0].id;

  await setAuthUid(db, null);
  const xferMovs = await db.query<{ movement_type: string; notes: string }>(
    `select movement_type, notes from consumable_movements where activity_id = $1`,
    [transferId],
  );
  assert.equal(
    xferMovs.rows.find((r) => r.movement_type === 'transfer_out')?.notes,
    'Transfer → Wakeboard Plant · 2 × 45 kg drum · ABC-123 · Juan',
  );
  assert.equal(
    xferMovs.rows.find((r) => r.movement_type === 'transfer_in')?.notes,
    'Transfer ← Pavia Plant · 2 × 45 kg drum · ABC-123 · Juan',
  );

  // 7. Idempotent backfill upgrades legacy "Auto from ..." notes while preserving manual notes
  await db.query(
    `update consumable_movements set notes = 'Auto from Bag Filter Replacement (5 um, New: 2, Washed: 0)' where activity_id = $1`,
    [bfNewId],
  );
  await db.query(
    `update consumable_movements set notes = 'Auto from Chlorine Refill log' where activity_id = $1`,
    [chlDirectId],
  );

  // Re-run migration 089 to verify idempotency and historical backfill
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '089_consumable_movement_notes.sql'), 'utf8'));

  assert.equal(
    (await db.query<{ notes: string }>(`select notes from consumable_movements where activity_id = $1`, [bfNewId])).rows[0].notes,
    'Bag Filter Replacement · BF1, BF2 (5 µm · 2 new)',
  );
  assert.equal(
    (await db.query<{ notes: string }>(`select notes from consumable_movements where activity_id = $1`, [chlDirectId])).rows[0].notes,
    'Direct Chlorination · Channel Tank · Shock chlorination',
  );
  // Manual movement note must remain untouched by backfill
  assert.equal(
    (await db.query<{ notes: string }>(`select notes from consumable_movements where id = $1`, [seedStockId])).rows[0].notes,
    'Manual seed for 089 transfer test',
  );

  // Cleanup test rows
  await db.query(`delete from daily_activities where id = any($1::uuid[])`, [
    [bfNewId, bfMixId, chlBothId, chlDirectId, chemId, wsId, fuelPurchId, transferId],
  ]);
  await db.query(`delete from consumable_movements where id = $1`, [seedStockId]);
}
