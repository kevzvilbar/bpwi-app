import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase', 'migrations');

describe('Supabase SQL migrations integrity', () => {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  it('has strictly sequential 3-digit prefixes with no gaps or duplicates', () => {
    assert.ok(files.length >= 34, `Expected at least 34 migrations, found ${files.length}`);
    const nums = files.map((f) => {
      const m = f.match(/^(\d{3})_/);
      assert.ok(m, `Migration filename must start with 3-digit prefix: ${f}`);
      return Number(m[1]);
    });
    for (let i = 0; i < nums.length; i += 1) {
      assert.equal(nums[i], i + 1, `Expected migration ${String(i + 1).padStart(3, '0')}, found ${files[i]}`);
    }
  });

  it('enables Row Level Security on every newly created public table', () => {
    const allSql = files.map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')).join('\n');
    const createdTables = [...allSql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z0-9_]+)/gi)].map(
      (m) => m[1].toLowerCase(),
    );
    const uniqueTables = [...new Set(createdTables)];
    assert.ok(uniqueTables.length > 0, 'Expected at least one CREATE TABLE statement');

    // Collect tables protected via dynamic `foreach t in array array[...] loop execute format('alter table %I enable row level security', t)`
    const dynamicRlsTables = new Set<string>();
    for (const block of allSql.matchAll(/foreach\s+t\s+in\s+array\s+array\[([^\]]+)\]\s+loop([\s\S]*?)end\s+loop/gi)) {
      if (/enable\s+row\s+level\s+security/i.test(block[2])) {
        for (const nameMatch of block[1].matchAll(/'([a-z0-9_]+)'/gi)) {
          dynamicRlsTables.add(nameMatch[1].toLowerCase());
        }
      }
    }

    for (const tbl of uniqueTables) {
      const rlsPattern = new RegExp(`alter\\s+table\\s+(?:public\\.)?${tbl}\\s+enable\\s+row\\s+level\\s+security`, 'i');
      const hasRls = rlsPattern.test(allSql) || dynamicRlsTables.has(tbl);
      assert.ok(hasRls, `Table "${tbl}" is missing ENABLE ROW LEVEL SECURITY in migrations`);
    }
  });

  it('documents 019–031 in supabase/migrations/README.md', () => {
    const readme = fs.readFileSync(path.join(MIGRATIONS_DIR, 'README.md'), 'utf8');
    assert.match(readme, /\b019\b/);
    assert.match(readme, /\b020\b/);
    assert.match(readme, /\b021\b/);
    assert.match(readme, /\b022\b/);
    assert.match(readme, /\b023\b/);
    assert.match(readme, /\b024\b/);
    assert.match(readme, /\b025\b/);
    assert.match(readme, /\b026\b/);
    assert.match(readme, /\b027\b/);
    assert.match(readme, /\b028\b/);
    assert.match(readme, /\b029\b/);
    assert.match(readme, /\b030\b/);
    assert.match(readme, /\b031\b/);
    assert.match(readme, /\b032\b/);
    assert.match(readme, /\b033\b/);
    assert.match(readme, /\b034\b/);
  });

  it('adds 24h auto-expiring sample logs and cleanup in 034_sample_logs.sql', () => {
    const sql34 = fs.readFileSync(path.join(MIGRATIONS_DIR, '034_sample_logs.sql'), 'utf8');
    for (const required of [
      'enforce_sample_log_lifecycle',
      'purge_expired_sample_records',
      'SAMPLE-JO-',
      'revoke all on function purge_expired_sample_records() from public, anon, authenticated',
    ]) {
      assert.ok(sql34.includes(required), `034_sample_logs.sql missing required construct: ${required}`);
    }
  });

  it('adds genset registry with unique active location index and transfer trigger in 033_genset_registry.sql', () => {
    const sql33 = fs.readFileSync(path.join(MIGRATIONS_DIR, '033_genset_registry.sql'), 'utf8');
    for (const required of [
      'create table if not exists gensets',
      'create table if not exists genset_transfers',
      'gensets_org_active_location_uidx',
      'log_genset_location_change',
      'audit_gensets',
    ]) {
      assert.ok(sql33.includes(required), `033_genset_registry.sql missing required construct: ${required}`);
    }
  });

  it('locks down first-admin bootstrap in 032_lock_down_first_admin_bootstrap.sql', () => {
    const sql32 = fs.readFileSync(path.join(MIGRATIONS_DIR, '032_lock_down_first_admin_bootstrap.sql'), 'utf8');
    for (const required of [
      'bootstrap_initial_org_admin',
      'Organization is not initialized; run bootstrap_initial_org_admin() before creating users',
      'revoke all on function bootstrap_initial_org_admin(text, text, text) from public, anon, authenticated',
    ]) {
      assert.ok(sql32.includes(required), `032_lock_down_first_admin_bootstrap.sql missing required construct: ${required}`);
    }
  });

  it('scopes audit_logs per org and locks first-org bootstrap in 031_scope_audit_logs_and_signup_controls.sql', () => {
    const sql31 = fs.readFileSync(path.join(MIGRATIONS_DIR, '031_scope_audit_logs_and_signup_controls.sql'), 'utf8');
    for (const required of [
      'add column if not exists organization_id uuid references organizations(id)',
      'idx_audit_logs_org_created',
      "organization_id = current_org() and current_role_name() = 'admin'",
      'pg_advisory_xact_lock',
    ]) {
      assert.ok(sql31.includes(required), `031_scope_audit_logs_and_signup_controls.sql missing required construct: ${required}`);
    }
  });

  it('hardens sign-up provisioning and adds user_profiles audit trigger in 030_security_hardening_signup_audit.sql', () => {
    const sql30 = fs.readFileSync(path.join(MIGRATIONS_DIR, '030_security_hardening_signup_audit.sql'), 'utf8');
    for (const required of [
      'allowed_signup_domains',
      'audit_user_profiles',
      'after insert or update or delete on user_profiles',
      'Multiple organizations exist; new users must be invited with an organization_id',
      'Sign-up restricted to approved email domains',
    ]) {
      assert.ok(sql30.includes(required), `030_security_hardening_signup_audit.sql missing required construct: ${required}`);
    }
    const legacyHtmlPath = path.resolve(process.cwd(), 'legacy', 'legacy-standalone.html');
    assert.equal(fs.existsSync(legacyHtmlPath), false, 'legacy/legacy-standalone.html must not exist in repository');
  });

  it('hardens route compute store to service_role, org keys, size caps, and cron purge in 029_harden_route_compute_store.sql', () => {
    const sql29 = fs.readFileSync(path.join(MIGRATIONS_DIR, '029_harden_route_compute_store.sql'), 'utf8');
    for (const required of [
      'drop function if exists check_route_compute_rate_limit(text, int, int)',
      'drop function if exists get_route_compute_cache(text)',
      'drop function if exists set_route_compute_cache(text, jsonb, jsonb, int)',
      'add column organization_id uuid not null references organizations(id)',
      'route_compute_cache_legs_chk',
      'route_compute_cache_polys_chk',
      'purge_expired_route_compute_state',
      'revoke all on function set_route_compute_cache(uuid, text, jsonb, jsonb) from public, anon, authenticated',
      'grant execute on function set_route_compute_cache(uuid, text, jsonb, jsonb) to service_role',
    ]) {
      assert.ok(sql29.includes(required), `029_harden_route_compute_store.sql missing required construct: ${required}`);
    }
  });

  it('adds shared route cache/rate-limit store and substitute colleague restriction in 028_route_compute_store_and_pm_sub_limit.sql', () => {
    const sql28 = fs.readFileSync(path.join(MIGRATIONS_DIR, '028_route_compute_store_and_pm_sub_limit.sql'), 'utf8');
    for (const required of [
      'create table if not exists route_compute_cache',
      'create table if not exists route_compute_rate_hits',
      'check_route_compute_rate_limit',
      'get_route_compute_cache',
      'set_route_compute_cache',
      '<@ array_append(coalesce(',
      'Operators may only credit themselves and the originally assigned operators when closing a PM task',
    ]) {
      assert.ok(sql28.includes(required), `028_route_compute_store_and_pm_sub_limit.sql missing required construct: ${required}`);
    }
  });

  it('adds pm_locations catalog, uniqueness index, and RLS policies in 027_pm_locations.sql', () => {
    const sql27 = fs.readFileSync(path.join(MIGRATIONS_DIR, '027_pm_locations.sql'), 'utf8');
    for (const required of [
      'create table if not exists pm_locations',
      'pm_locations_org_name_lower_uidx',
      'enable row level security',
      'pm_locations read',
      'pm_locations write',
    ]) {
      assert.ok(sql27.includes(required), `027_pm_locations.sql missing required construct: ${required}`);
    }
  });

  it('fixes unchanged target re-validation on item status updates in 026_fix_change_request_item_org_trigger.sql', () => {
    const sql26 = fs.readFileSync(path.join(MIGRATIONS_DIR, '026_fix_change_request_item_org_trigger.sql'), 'utf8');
    assert.ok(sql26.includes('validate_change_request_item_org'), '026 missing validate_change_request_item_org');
    assert.ok(sql26.includes('new.target_id is distinct from old.target_id'), '026 missing distinct target_id guard');
  });

  it('hardens PM operator close RLS & trigger in 025_harden_pm_operator_close.sql', () => {
    const sql25 = fs.readFileSync(path.join(MIGRATIONS_DIR, '025_harden_pm_operator_close.sql'), 'utf8');
    for (const required of [
      "status <> 'done'",
      'current_operator_id() = any(completed_by_operator_ids)',
      'Operators cannot reopen or modify completed PM tasks',
      'Unlisted operators may only close open PM tasks as done',
    ]) {
      assert.ok(sql25.includes(required), `025_harden_pm_operator_close.sql missing required construct: ${required}`);
    }
  });

  it('tracks actual PM performers safely in 024_pm_actual_performers.sql', () => {
    const sql24 = fs.readFileSync(path.join(MIGRATIONS_DIR, '024_pm_actual_performers.sql'), 'utf8');
    for (const required of [
      'completed_by_operator_ids',
      'pm_tasks operator close',
      'enforce_operator_pm_update',
      'assigned_operator_ids is distinct from old.assigned_operator_ids',
    ]) {
      assert.ok(sql24.includes(required), `024_pm_actual_performers.sql missing required construct: ${required}`);
    }
  });

  it('consolidates station codes cleanly in 022_consolidate_station_codes.sql', () => {
    const sql22 = fs.readFileSync(path.join(MIGRATIONS_DIR, '022_consolidate_station_codes.sql'), 'utf8');
    for (const required of [
      'consolidate_station_codes_for_org',
      'revoke all on function consolidate_station_codes_for_org',
      'Plant Operations',
      'Field Operations',
      'Water Delivery',
    ]) {
      assert.ok(sql22.includes(required), `022_consolidate_station_codes.sql missing required construct: ${required}`);
    }
  });

  it('hardens change requests in 020_change_requests_hardening.sql', () => {
    const sql20 = fs.readFileSync(path.join(MIGRATIONS_DIR, '020_change_requests_hardening.sql'), 'utf8');
    for (const required of [
      'drop function if exists approve_change_request',
      'p_allow_self_override',
      'partially_approved',
      'trg_validate_change_request_item_org',
      'trg_guard_change_request_transition',
    ]) {
      assert.ok(sql20.includes(required), `020_change_requests_hardening.sql missing required construct: ${required}`);
    }
  });

  it('applies Phase 3 security hardening in 021_security_hardening.sql without committed employee names', () => {
    const sql21 = fs.readFileSync(path.join(MIGRATIONS_DIR, '021_security_hardening.sql'), 'utf8');
    for (const required of [
      'app.change_request_rpc',
      'set public = false',
      'activity-media org read',
      'revoke all on function seed_bpwi_iloilo_org_chart',
    ]) {
      assert.ok(sql21.includes(required), `021_security_hardening.sql missing required construct: ${required}`);
    }

    const allSql = files.map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')).join('\n');
    const encodedNames = [
      'SGVybmFuIFRhbGF2ZXJh',
      'S2V2aW4gVmlsYmFy',
      'QXJub2xkIERpYWRheQ==',
      'Sm9uZWxhIEFtb3lhbg==',
      'QW5kcmVhIEZhaXRoIEdhbG9u',
      'TWF5cm9zZSBMZWJ1bmE=',
      'R2hlbHNvbiBWaWVqbw==',
      'SmFzc29uIFNhbGFyZGE=',
      'SGF5ZGVsaW5lIFF1aW50bw==',
    ];
    for (const encoded of encodedNames) {
      const target = Buffer.from(encoded, 'base64').toString('utf8');
      assert.ok(!allSql.includes(target), 'Committed migrations must not contain employee PII names');
    }
  });

  it('creates consumables inventory tables with RLS and activity sync trigger in 039_consumables_inventory.sql', () => {
    const sql39 = fs.readFileSync(path.join(MIGRATIONS_DIR, '039_consumables_inventory.sql'), 'utf8');
    for (const required of [
      'create table if not exists consumable_items',
      'create table if not exists consumable_movements',
      'alter table consumable_items enable row level security',
      'alter table consumable_movements enable row level security',
      'seed_default_consumables',
      'sync_consumable_inventory_from_activity',
    ]) {
      assert.ok(sql39.includes(required), `039_consumables_inventory.sql missing required construct: ${required}`);
    }
  });

  it('hardens daily_activities delete/received_at, seed permissions, and inventory accuracy/RPC in 040_field_integrity_and_inventory_hardening.sql', () => {
    const sql40 = fs.readFileSync(path.join(MIGRATIONS_DIR, '040_field_integrity_and_inventory_hardening.sql'), 'utf8');
    for (const required of [
      'daily_activities delete',
      "status not in ('verified', 'flagged')",
      'add column if not exists received_at timestamptz',
      'new.received_at := now()',
      'revoke all on function seed_default_consumables(uuid) from public, anon, authenticated',
      'get_consumable_site_balances',
      'revoke all on function get_consumable_site_balances() from public, anon',
    ]) {
      assert.ok(sql40.includes(required), `040_field_integrity_and_inventory_hardening.sql missing required construct: ${required}`);
    }

    const rootReadme = fs.readFileSync(path.resolve(process.cwd(), 'README.md'), 'utf8');
    const migrationsReadme = fs.readFileSync(path.join(MIGRATIONS_DIR, 'README.md'), 'utf8');
    // Newest-filename drift is covered by 'Migration documentation stays in sync' below.
    assert.ok(rootReadme.length > 0);
    assert.match(migrationsReadme, /\b042\b/);
    assert.match(migrationsReadme, /\b043\b/);
    assert.match(migrationsReadme, /\b044\b/);
    assert.match(migrationsReadme, /\b045\b/);
    assert.match(migrationsReadme, /\b046\b/);
    assert.match(migrationsReadme, /\b047\b/);
    assert.match(migrationsReadme, /\b048\b/);
    assert.match(migrationsReadme, /\b049\b/);
    assert.match(migrationsReadme, /\b050\b/);
    assert.match(migrationsReadme, /\b051\b/);
    assert.match(migrationsReadme, /\b052\b/);
    assert.match(migrationsReadme, /\b053\b/);
    assert.match(migrationsReadme, /\b054\b/);
    assert.match(migrationsReadme, /\b055\b/);
    assert.match(migrationsReadme, /\b056\b/);

    const sql55 = fs.readFileSync(path.join(MIGRATIONS_DIR, '055_non_destructive_seed_and_genset_hardening.sql'), 'utf8');
    for (const required of [
      'max_active_gensets',
      'on conflict (organization_id, lower(trim(name))) do nothing',
      'gensets_status_location_chk',
      'on delete restrict',
      'transfer_genset',
      'gensets_updated',
    ]) {
      assert.ok(sql55.includes(required), `055_non_destructive_seed_and_genset_hardening.sql missing required construct: ${required}`);
    }

    const sql56 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '056_location_fks_genset_assignments_and_event_genset_ids.sql'),
      'utf8',
    );
    for (const required of [
      'create table if not exists pm_task_locations',
      'create table if not exists genset_assignments',
      'deferrable initially deferred',
      'create or replace function swap_gensets',
      'create or replace function propagate_pm_location_rename',
      'create or replace function resolve_activity_genset_id',
      'create or replace function resolve_pm_completion_genset',
      'completed_genset_id',
      'genset_assigned_at',
    ]) {
      assert.ok(sql56.includes(required), `056_location_fks_genset_assignments_and_event_genset_ids.sql missing required construct: ${required}`);
    }
  });

  it('closes flagged-reset delete bypass and requires chlorine chemicalType/unit match in 041_harden_reviewed_deletes_and_chlorine_units.sql', () => {
    const sql41 = fs.readFileSync(path.join(MIGRATIONS_DIR, '041_harden_reviewed_deletes_and_chlorine_units.sql'), 'utf8');
    for (const required of [
      'daily_activities delete',
      'verified_at is null',
      "v_unit not in ('l', 'liter', 'liters', 'litre', 'litres')",
      "v_unit <> 'kg'",
    ]) {
      assert.ok(sql41.includes(required), `041_harden_reviewed_deletes_and_chlorine_units.sql missing required construct: ${required}`);
    }
  });

  it('scopes storage reads, enforces photo_hold & 180d/365d retention, expands PII cleanup, and restricts viewer job_orders in 042', () => {
    const sql42 = fs.readFileSync(path.join(MIGRATIONS_DIR, '042_photo_storage_retention_and_jo_rls.sql'), 'utf8');
    for (const required of [
      'activity-media org read',
      'from public.daily_activities da',
      'photo_hold',
      "interval '180 days'",
      "interval '365 days'",
      'purge_expired_telemetry_pii',
      "'witnessedBy'",
      'account_name = null',
      'job_orders read',
      "current_role_name() in ('admin', 'scheduler', 'manager', 'operator')",
    ]) {
      assert.ok(sql42.includes(required), `042_photo_storage_retention_and_jo_rls.sql missing required construct: ${required}`);
    }
  });

  it('hardens user_profiles write WITH CHECK, log dates/created_at, and scheduler/manager boundaries in 043', () => {
    const sql43 = fs.readFileSync(path.join(MIGRATIONS_DIR, '043_harden_role_boundaries_and_log_dates.sql'), 'utf8');
    for (const required of [
      'profile admin write',
      'with check (organization_id = current_org() and current_role_name() = \'admin\')',
      'new.created_at := old.created_at;',
      'Only admins can change activity_date after submission',
      'Schedulers cannot create',
      'Department heads can only create sample logs, not real records',
      'guard_dept_head_real_log_changes',
    ]) {
      assert.ok(sql43.includes(required), `043_harden_role_boundaries_and_log_dates.sql missing required construct: ${required}`);
    }
  });

  it('adds shared multi-base starting points table and RLS in 044_route_bases.sql', () => {
    const sql44 = fs.readFileSync(path.join(MIGRATIONS_DIR, '044_route_bases.sql'), 'utf8');
    for (const required of [
      'create table if not exists route_bases',
      'route_bases_org_name_lower_uidx',
      'route_bases_org_default_uidx',
      'validate_route_base_row',
      'enable row level security',
      'route_bases read',
      'route_bases write',
    ]) {
      assert.ok(sql44.includes(required), `044_route_bases.sql missing required construct: ${required}`);
    }
  });

  it('seeds PAC & Polymer (Cationic) and handles Pavia Plant chemical_dosing in 045_pac_polymer_consumables.sql', () => {
    const sql45 = fs.readFileSync(path.join(MIGRATIONS_DIR, '045_pac_polymer_consumables.sql'), 'utf8');
    for (const required of [
      "'PAC'",
      "'POLYMER_CATIONIC'",
      'revoke all on function seed_default_consumables(uuid) from public, anon, authenticated',
      "'chemical_dosing'",
      'PAC & Polymer Dosing is applicable only at Pavia Plant',
      "v_pac_unit in ('sack', 'sacks', 'bag', 'bags')",
      "v_poly_unit in ('sack', 'sacks', 'bag', 'bags')",
    ]) {
      assert.ok(sql45.includes(required), `045_pac_polymer_consumables.sql missing required construct: ${required}`);
    }
  });

  it('adds configurable Pavia meters, custom_meters, and Belcy 1" commercial tap in 057_pavia_plant_meters.sql', () => {
    const sql57 = fs.readFileSync(path.join(MIGRATIONS_DIR, '057_pavia_plant_meters.sql'), 'utf8');
    for (const required of [
      'belcy_meter_serial',
      'meter_labels',
      'custom_meters',
      'belcy_commercial_m3',
      'custom_meter_readings',
      'guard_pavia_daily_reading_row',
    ]) {
      assert.ok(sql57.includes(required), `057_pavia_plant_meters.sql missing required construct: ${required}`);
    }
  });

  it('adds profile signatures, save_my_signature RPC, and report/activity stamps in 058_user_signatures_and_report_stamps.sql', () => {
    const sql58 = fs.readFileSync(path.join(MIGRATIONS_DIR, '058_user_signatures_and_report_stamps.sql'), 'utf8');
    for (const required of [
      'signature_data',
      'save_my_signature',
      'prepared_signature_data',
      'verified_signature_data',
      'checked_signature_data',
      'guard_dept_head_real_log_changes',
      'touch_daily_activities_updated_at',
      'guard_accomplishment_report_integrity',
    ]) {
      assert.ok(sql58.includes(required), `058_user_signatures_and_report_stamps.sql missing required construct: ${required}`);
    }
  });

  it('moves signatures to private user_signatures table and enforces server-bound stamps in 059_server_bound_signatures_and_private_table.sql', () => {
    const sql59 = fs.readFileSync(path.join(MIGRATIONS_DIR, '059_server_bound_signatures_and_private_table.sql'), 'utf8');
    for (const required of [
      'user_signatures',
      'user_signatures owner select',
      'save_my_signature',
      'touch_daily_activities_updated_at',
      'guard_accomplishment_report_integrity',
      'guard_job_order_signatures',
      'trg_job_orders_signature_guard',
      'Prepared signature cannot be modified after submission',
    ]) {
      assert.ok(
        sql59.includes(required),
        `059_server_bound_signatures_and_private_table.sql missing required construct: ${required}`,
      );
    }
  });

  it('wires washed bag filter ready stock and restocking in 060_washed_bag_filter_inventory.sql', () => {
    const sql60 = fs.readFileSync(path.join(MIGRATIONS_DIR, '060_washed_bag_filter_inventory.sql'), 'utf8');
    for (const required of [
      'BAG_FILTER_5UM_WASHED',
      'BAG_FILTER_50UM_WASHED',
      'BAG_FILTER_100UM_WASHED',
      'BAG_FILTER_150UM_WASHED',
      'washedReturnedCount',
      'sync_consumable_bag_filter',
      'sync_consumable_stock_transfer',
    ]) {
      assert.ok(
        sql60.includes(required),
        `060_washed_bag_filter_inventory.sql missing required construct: ${required}`,
      );
    }
  });

  it('creates NWRB quarterly water extraction schema, triggers, and activity sync in 061_nwrb_water_extraction.sql', () => {
    const sql61 = fs.readFileSync(path.join(MIGRATIONS_DIR, '061_nwrb_water_extraction.sql'), 'utf8');
    for (const required of [
      'nwrb_permittee_profile',
      'nwrb_sources',
      'nwrb_monthly_readings',
      'nwrb_meter_replacements',
      'nwrb_quarterly_submissions',
      'guard_nwrb_submission_signatures',
      'seed_nwrb_sources_from_locations',
      'sync_nwrb_reading_from_activity',
    ]) {
      assert.ok(
        sql61.includes(required),
        `061_nwrb_water_extraction.sql missing required construct: ${required}`,
      );
    }
  });

  it('adds NWRB permittee profiles, source assignment and a cross-org guard in 064_nwrb_permittee_profiles.sql', () => {
    const sql64 = fs.readFileSync(path.join(MIGRATIONS_DIR, '064_nwrb_permittee_profiles.sql'), 'utf8');
    for (const required of [
      'nwrb_permittee_profiles',
      'enable row level security',
      'permittee_profile_id',
      'on delete set null',
      'guard_nwrb_source_profile_org',
      'set search_path = public',
    ]) {
      assert.ok(sql64.includes(required), `064_nwrb_permittee_profiles.sql missing required construct: ${required}`);
    }
  });

  it('restricts Wakeboard NWRB reporting to well sources only in 062_nwrb_wakeboard_well_only.sql', () => {
    const sql62 = fs.readFileSync(path.join(MIGRATIONS_DIR, '062_nwrb_wakeboard_well_only.sql'), 'utf8');
    for (const required of [
      'seed_nwrb_sources_from_locations',
      'validate_daily_activity_site',
      'sync_nwrb_reading_from_activity',
      'wakeboard plant',
      'Wakeboard Well 1 or Wakeboard Well 2',
    ]) {
      assert.ok(
        sql62.includes(required),
        `062_nwrb_wakeboard_well_only.sql missing required construct: ${required}`,
      );
    }
  });

  it('adds desludging site validation and two-way PMS task sync in 065_desludging_activity_and_pm_sync.sql', () => {
    const sql65 = fs.readFileSync(path.join(MIGRATIONS_DIR, '065_desludging_activity_and_pm_sync.sql'), 'utf8');
    for (const required of [
      'validate_daily_activity_site',
      'sync_desludging_pm_tasks',
      'trg_daily_activities_sync_desludging_pm',
      'pavia plant floc tank 1',
      'pavia plant clarifier 1',
    ]) {
      assert.ok(
        sql65.includes(required),
        `065_desludging_activity_and_pm_sync.sql missing required construct: ${required}`,
      );
    }
  });

  it('adds strict chlorine DPD reagent gate and inventory auto-deduction in 069_chlorine_reagent_quality_checks.sql', () => {
    const sql69 = fs.readFileSync(path.join(MIGRATIONS_DIR, '069_chlorine_reagent_quality_checks.sql'), 'utf8');
    for (const required of [
      'enforce_chlorine_reagent_before_ppm',
      'trg_daily_activities_chlorine_reagent_gate',
      'sync_consumable_chlorine_reagent',
      'CHLORINE_REAGENT',
      'sync_consumable_inventory_from_activity',
    ]) {
      assert.ok(
        sql69.includes(required),
        `069_chlorine_reagent_quality_checks.sql missing required construct: ${required}`,
      );
    }
  });

  it('adds atomic org-chart RPCs and explicit REVOKE EXECUTE hardening in 072', () => {
    const sql72 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '072_org_chart_atomic_rpcs_and_definer_hardening.sql'),
      'utf8',
    );
    for (const required of [
      'restructure_org_positions',
      'assign_user_to_position',
      'revoke all on function public.current_org() from public, anon',
      'revoke all on function public.current_role_name() from public, anon',
      'revoke all on function public.current_operator_id() from public, anon',
      'revoke all on function public.has_edit_grant(date) from public, anon',
      'revoke all on function public.is_approver() from public, anon',
      'revoke all on function public.submit_change_request(uuid, text) from public, anon',
      'definer anon execute revoked',
    ]) {
      assert.ok(
        sql72.includes(required),
        `072_org_chart_atomic_rpcs_and_definer_hardening.sql missing required construct: ${required}`,
      );
    }
  });

  it('adds Pavia meter remarks table, Head/Admin RLS, and repair/replacement resolution triggers in 074', () => {
    const sql74 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '074_pavia_meter_remarks_and_repair.sql'),
      'utf8',
    );
    for (const required of [
      'create table if not exists public.pavia_meter_remarks',
      'pavia_meter_remarks_org_meter_open_uidx',
      'alter table public.pavia_meter_remarks enable row level security',
      "current_role_name() in ('admin', 'manager')",
      'resolve_pavia_meter_remark_on_repair',
      'resolve_pavia_meter_remark_on_replacement',
      'plant_meter_repair',
      'revoke all on function public.setup_health() from public, anon',
    ]) {
      assert.ok(
        sql74.includes(required),
        `074_pavia_meter_remarks_and_repair.sql missing required construct: ${required}`,
      );
    }
  });

  it('adds Incident Reports (BPHRD-F-0043) table, RLS, server-bound signature guard, notifications, and storage policies in 076', () => {
    const sql76 = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '076_incident_reports.sql'),
      'utf8',
    );
    for (const required of [
      'create table if not exists public.incident_reports',
      'alter table public.incident_reports enable row level security',
      'incident_reports read',
      'guard_incident_report_row',
      'notify_on_incident_report',
      'audit_incident_reports',
      'from public.user_signatures',
      'Noted incident reports are locked and cannot be modified',
      'Submitted incident report contents cannot be altered during review',
      'incident-%',
      'revoke all on function public.setup_health() from public, anon',
    ]) {
      assert.ok(
        sql76.includes(required),
        `076_incident_reports.sql missing required construct: ${required}`,
      );
    }
  });

  it('revokes EXECUTE from PUBLIC/anon on every non-trigger SECURITY DEFINER function across all migrations', () => {
    const allSql = files.map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')).join('\n');
    const fnRegex =
      /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z0-9_]+)\s*\(([^)]*)\)\s*returns\s+([a-z0-9_\s[\]]+)/gi;
    const missing: string[] = [];
    const seen = new Set<string>();

    for (const f of files) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
      let m: RegExpExecArray | null;
      while ((m = fnRegex.exec(sql)) !== null) {
        const start = m.index;
        const after = sql.slice(start);
        const dollarMatch = after.match(/\$[a-zA-Z0-9_]*\$/);
        let endIdx = 4000;
        if (dollarMatch) {
          const tag = dollarMatch[0];
          const firstPos = after.indexOf(tag);
          const secondPos = after.indexOf(tag, firstPos + tag.length);
          if (secondPos > 0) {
            const semiPos = after.indexOf(';', secondPos + tag.length);
            endIdx = semiPos > 0 ? semiPos + 1 : secondPos + tag.length + 200;
          }
        }
        const chunk = after.slice(0, endIdx);
        if (!/security\s+definer/i.test(chunk)) continue;
        if (/^trigger\b/i.test(m[3].trim())) continue;

        const name = m[1].toLowerCase();
        if (seen.has(name)) continue;
        seen.add(name);

        const revRe = new RegExp(
          `revoke\\s+(?:all|execute)\\s+on\\s+function\\s+(?:public\\.)?${name}\\b[^;]*from\\s+[^;]*(?:public|anon)`,
          'i',
        );
        if (!revRe.test(allSql)) {
          missing.push(`${name} (${f})`);
        }
      }
    }

    assert.deepEqual(
      missing,
      [],
      `Non-trigger SECURITY DEFINER functions missing REVOKE EXECUTE FROM PUBLIC/anon: ${missing.join(', ')}`,
    );
  });

  it('prevents SQL integration test modules from replaying individual migrations outside context.ts', () => {
    const sqlIntegrationDir = path.resolve(process.cwd(), 'lib', '__tests__', 'sql-integration');
    const offenders: string[] = [];
    for (const entry of fs.readdirSync(sqlIntegrationDir).sort()) {
      if (!entry.endsWith('.ts') || entry === 'context.ts') continue;
      const body = fs.readFileSync(path.join(sqlIntegrationDir, entry), 'utf8');
      if (/\bMIGRATIONS_DIR\b/.test(body) || /readFileSync\s*\([^)]*\.sql/.test(body)) {
        offenders.push(entry);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `SQL integration modules must not read or replay individual migration files directly (use context.ts helpers instead): ${offenders.join(', ')}`,
    );
  });
});

describe('Migration documentation stays in sync with supabase/migrations', () => {
  const sqlFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const latestFile = sqlFiles[sqlFiles.length - 1];
  const latestNum = latestFile.slice(0, 3);

  const ROOT = process.cwd();
  const DOCS = {
    'README.md': fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'),
    'HANDOVER.md': fs.readFileSync(path.join(ROOT, 'HANDOVER.md'), 'utf8'),
    'supabase/migrations/README.md': fs.readFileSync(path.join(MIGRATIONS_DIR, 'README.md'), 'utf8'),
  } as const;

  it('every `001`–`NNN` range in the docs ends at the newest migration on disk', () => {
    for (const [name, text] of Object.entries(DOCS)) {
      // Matches `001`–`065` (en dash, em dash or hyphen); the literal `NNN` placeholder is ignored.
      // Index bullets such as "- `001`–`006`: Core schema" are legitimate sub-ranges, so skip them.
      const prose = text
        .split('\n')
        .filter((line) => !/^\s*-\s*`001`/.test(line))
        .join('\n');
      const ranges = [...prose.matchAll(/`001`\s*[–—-]\s*`(\d{3})`/g)];
      for (const m of ranges) {
        assert.equal(
          m[1],
          latestNum,
          `${name} documents migrations 001–${m[1]} but the newest file is ${latestFile}. Update the range.`,
        );
      }
    }
    assert.ok(
      /`001`\s*[–—-]\s*`\d{3}`/.test(DOCS['supabase/migrations/README.md']),
      'supabase/migrations/README.md must state the 001–NNN range',
    );
  });

  it('every NNN_name.sql filename cited in the docs exists, and the newest migration is cited in each doc', () => {
    for (const [name, text] of Object.entries(DOCS)) {
      for (const m of text.matchAll(/`(\d{3}_[a-z0-9_]+\.sql)`/gi)) {
        assert.ok(
          sqlFiles.includes(m[1]) || m[1] === 'NNN_name.sql',
          `${name} cites ${m[1]}, which does not exist in supabase/migrations/`,
        );
      }
    }
    assert.ok(
      DOCS['README.md'].includes(latestFile),
      `README.md must cite the newest migration ${latestFile} in its setup instructions`,
    );
    assert.ok(
      DOCS['HANDOVER.md'].includes(`supabase/migrations/${latestFile}`),
      `HANDOVER.md "Latest database migration" must link to ${latestFile}`,
    );
    assert.ok(
      DOCS['supabase/migrations/README.md'].includes(latestFile),
      `supabase/migrations/README.md Option B must end at ${latestFile}`,
    );
  });

  it('the migration index describes the newest migration', () => {
    assert.match(
      DOCS['supabase/migrations/README.md'],
      new RegExp(`^- \`${latestNum}\`[:–—-]`, 'm'),
      `supabase/migrations/README.md "Migration Index" has no entry for ${latestNum}`,
    );
  });

  it('ARCHITECTURE.md does not claim public OSRM is used by default (code defaults it OFF)', () => {
    const arch = fs.readFileSync(path.join(ROOT, 'docs', 'ARCHITECTURE.md'), 'utf8');
    assert.doesNotMatch(arch, /public OSRM servers are used by default/i);
  });
});
