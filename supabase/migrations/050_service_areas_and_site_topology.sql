-- 050: BPWI Service Areas & Site Topology, Wakeboard Sub-Assets, & Chlorine DPD Reagents
--  1. Add structured site metadata columns on `pm_locations` (`area_code`, `site_type`,
--     `tank_type`, `network_group`, `inventory_site_name`, `is_active`) while keeping
--     existing rows untouched for backwards compatibility.
--  2. Seed canonical plants, wells, tanks, sedimentation channel, bulk metering points,
--     and subdivision zones (`BAR` Phases 1-4, `PRR` Villages 1-4, `PR2` Phases 1-3,
--     `DHP` Phases 1-2 + Tank 1/2 + Court + Bulk Meter, `LEG` Bulk Supply + Tanks 1-3 +
--     Sites 1-5 + inactive `LEG Well 2`, `Pavia Plant`, `Wakeboard Plant` + `Wakeboard Well 1/2`
--     + `Wakeboard Channel`) via `seed_bpwi_site_topology(uuid)`.
--  3. Seed `CHLORINE_REAGENT` (Chlorine DPD Reagent for residual checking) in
--     `seed_default_consumables(uuid)` and `consumable_pack_sizes` (`pcs` = 1, `box_100` = 100).
--  4. Consolidate `Wakeboard Well 1`/`Wakeboard Well 2` chlorine refills to `Wakeboard Plant`
--     via `pm_locations.inventory_site_name` inside `sync_consumable_chlorine_refill()`.

alter table pm_locations
  add column if not exists area_code text,
  add column if not exists site_type text not null default 'other',
  add column if not exists tank_type text not null default 'none',
  add column if not exists network_group text,
  add column if not exists inventory_site_name text,
  add column if not exists is_active boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pm_locations_site_type_chk'
  ) then
    alter table pm_locations
      add constraint pm_locations_site_type_chk
      check (site_type in ('plant', 'well', 'tank', 'sedimentation', 'bulk_meter', 'zone', 'yard', 'other'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'pm_locations_tank_type_chk'
  ) then
    alter table pm_locations
      add constraint pm_locations_tank_type_chk
      check (tank_type in ('ewt', 'ground', 'sedimentation', 'none'));
  end if;
end $$;

create index if not exists pm_locations_org_area_type_idx
  on pm_locations (organization_id, area_code, site_type, is_active);

create or replace function seed_bpwi_site_topology(p_org_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is null then
    return;
  end if;

  insert into pm_locations (
    organization_id, name, sort_order,
    area_code, site_type, tank_type, network_group, inventory_site_name, is_active
  ) values
    -- Plants & Wakeboard Sub-Assets (PRR / BAR-PR2-PRR-DHP interconnected network)
    (p_org_id, 'Pavia Plant',         1, 'PLANT', 'plant',         'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'Wakeboard Plant',     2, 'PLANT', 'plant',         'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'Wakeboard Well 1',    3, 'PLANT', 'well',          'none',          'bar_pr2_prr_dhp', 'Wakeboard Plant', true),
    (p_org_id, 'Wakeboard Well 2',    4, 'PLANT', 'well',          'none',          'bar_pr2_prr_dhp', 'Wakeboard Plant', true),
    (p_org_id, 'Wakeboard Channel',   5, 'PLANT', 'sedimentation', 'sedimentation', 'bar_pr2_prr_dhp', 'Wakeboard Plant', true),

    -- BAR — Deca Homes Sta. Barbara Resort and Residences (5 Wells w/ EWT + Phases 1-4)
    (p_org_id, 'BAR Well 1',         10, 'BAR',   'well',          'ewt',           'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Well 2',         11, 'BAR',   'well',          'ewt',           'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Well 3',         12, 'BAR',   'well',          'ewt',           'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Well 4',         13, 'BAR',   'well',          'ewt',           'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Well 5',         14, 'BAR',   'well',          'ewt',           'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Phase 1',        15, 'BAR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Phase 2',        16, 'BAR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Phase 3',        17, 'BAR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'BAR Phase 4',        18, 'BAR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),

    -- PRR — Deca Homes Pavia Resort and Residences (Well 1 w/ Ground Tank + Villages 1-4)
    (p_org_id, 'PRR Well 1',         20, 'PRR',   'well',          'ground',        'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PRR Village 1',      21, 'PRR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PRR Village 2',      22, 'PRR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PRR Village 3',      23, 'PRR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PRR Village 4',      24, 'PRR',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),

    -- PR2 — Deca Homes Pavia Resort and Residences 2 (Wells 5-6 w/ EWT + Phases 1-3)
    (p_org_id, 'PR2 Well 5',         30, 'PR2',   'well',          'ewt',           'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PR2 Well 6',         31, 'PR2',   'well',          'ewt',           'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PR2 Phase 1',        32, 'PR2',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PR2 Phase 2',        33, 'PR2',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'PR2 Phase 3',        34, 'PR2',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),

    -- DHP — Deca Homes Pavia (Ground Tanks 1-2, DHP Court yard + Ground Tank, Bulk Meter, Phases 1-2)
    (p_org_id, 'DHP Tank 1',         40, 'DHP',   'tank',          'ground',        'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'DHP Tank 2',         41, 'DHP',   'tank',          'ground',        'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'DHP Court',          42, 'DHP',   'yard',          'ground',        'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'DHP Bulk Meter',     43, 'DHP',   'bulk_meter',    'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'DHP Phase 1',        44, 'DHP',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),
    (p_org_id, 'DHP Phase 2',        45, 'DHP',   'zone',          'none',          'bar_pr2_prr_dhp', null,              true),

    -- LEG — Deca Homes Leganes (Standalone Bulk Supply, Tanks 1-3 EWT, Sites 1-5, inactive Well 2)
    (p_org_id, 'LEG Bulk Water Supply', 50, 'LEG', 'bulk_meter',   'none',          'leganes',         null,              true),
    (p_org_id, 'LEG Tank 1',         51, 'LEG',   'tank',          'ewt',           'leganes',         null,              true),
    (p_org_id, 'LEG Tank 2',         52, 'LEG',   'tank',          'ewt',           'leganes',         null,              true),
    (p_org_id, 'LEG Tank 3',         53, 'LEG',   'tank',          'ewt',           'leganes',         null,              true),
    (p_org_id, 'LEG Site 1',         54, 'LEG',   'zone',          'none',          'leganes',         null,              true),
    (p_org_id, 'LEG Site 2',         55, 'LEG',   'zone',          'none',          'leganes',         null,              true),
    (p_org_id, 'LEG Site 3',         56, 'LEG',   'zone',          'none',          'leganes',         null,              true),
    (p_org_id, 'LEG Site 4',         57, 'LEG',   'zone',          'none',          'leganes',         null,              true),
    (p_org_id, 'LEG Site 5',         58, 'LEG',   'zone',          'none',          'leganes',         null,              true),
    (p_org_id, 'LEG Well 2',         59, 'LEG',   'well',          'none',          'leganes',         null,              false)
  on conflict (organization_id, lower(trim(name))) do update
    set area_code = excluded.area_code,
        site_type = excluded.site_type,
        tank_type = excluded.tank_type,
        network_group = excluded.network_group,
        inventory_site_name = excluded.inventory_site_name,
        is_active = excluded.is_active;
end $$;

revoke all on function seed_bpwi_site_topology(uuid) from public, anon, authenticated;
grant execute on function seed_bpwi_site_topology(uuid) to service_role;

-- Update default consumables seeding to include Chlorine DPD Reagents (residual checking)
create or replace function seed_default_consumables(p_org_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is null then
    return;
  end if;

  insert into consumable_items (organization_id, code, name, category, unit, low_stock_threshold, sort_order)
  values
    (p_org_id, 'CHLORINE_GRAN', 'Chlorine — Calcium Hypochlorite 70% (Granules)', 'chlorine', 'kg', 25, 10),
    (p_org_id, 'CHLORINE_LIQ', 'Chlorine — Sodium Hypochlorite 12.5% (Liquid)', 'chlorine', 'L', 20, 20),
    (p_org_id, 'CHLORINE_REAGENT', 'Chlorine DPD Reagent (Residual Checking)', 'chlorine', 'pcs', 50, 22),
    (p_org_id, 'PAC', 'Poly Aluminum Chloride (PAC)', 'chemical', 'kg', 50, 25),
    (p_org_id, 'POLYMER_CATIONIC', 'Polymer (Cationic)', 'chemical', 'kg', 25, 26),
    (p_org_id, 'GASOLINE', 'Gasoline', 'fuel', 'L', 20, 30),
    (p_org_id, 'DIESEL', 'Diesel', 'fuel', 'L', 40, 40),
    (p_org_id, 'BAG_FILTER_5UM', 'Bag Filter — 5 Microns', 'supplies', 'pcs', 12, 50),
    (p_org_id, 'BAG_FILTER_50UM', 'Bag Filter — 50 Microns', 'supplies', 'pcs', 6, 51),
    (p_org_id, 'BAG_FILTER_100UM', 'Bag Filter — 100 Microns', 'supplies', 'pcs', 6, 52),
    (p_org_id, 'BAG_FILTER_150UM', 'Bag Filter — 150 Microns', 'supplies', 'pcs', 6, 53)
  on conflict do nothing;
end $$;

revoke all on function seed_default_consumables(uuid) from public, anon, authenticated;
grant execute on function seed_default_consumables(uuid) to service_role;

insert into consumable_pack_sizes (item_code, pack_unit, label, factor) values
  ('CHLORINE_REAGENT', 'pcs', 'Sachets / Packs (pcs)', 1),
  ('CHLORINE_REAGENT', 'box_100', 'Boxes (100 sachets)', 100)
on conflict (item_code, pack_unit) do update
  set label = excluded.label,
      factor = excluded.factor;

do $$
declare
  v_org record;
begin
  for v_org in select id from organizations loop
    perform seed_bpwi_site_topology(v_org.id);
    perform seed_default_consumables(v_org.id);
  end loop;
end $$;

-- Route chlorine refills at sub-assets (e.g. Wakeboard Well 1/2) to their consolidated plant inventory
create or replace function sync_consumable_chlorine_refill(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_inv_site text;
  v_date date;
  v_qty numeric;
  v_chem text;
  v_unit text;
  v_code text;
  v_item_id uuid;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := nullif(btrim(coalesce(p_act.site_or_well, '')), '');
  if v_site is null then
    return;
  end if;

  select nullif(btrim(pl.inventory_site_name), '')
    into v_inv_site
    from pm_locations pl
    where pl.organization_id = p_act.organization_id
      and lower(btrim(pl.name)) = lower(v_site)
    limit 1;
  if v_inv_site is not null then
    v_site := v_inv_site;
  end if;

  v_qty := parse_positive_consumable_qty(p_act.details->>'amountAdded');
  if v_qty is null then
    return;
  end if;

  v_chem := lower(btrim(coalesce(p_act.details->>'chemicalType', '')));
  v_unit := lower(btrim(coalesce(p_act.details->>'amountUnit', '')));
  if v_chem ~ '(sodium|liquid|12\.5)' then
    if v_unit not in ('l', 'liter', 'liters', 'litre', 'litres') then
      raise exception 'Liquid chlorine (%) requires unit L, got "%"',
        coalesce(p_act.details->>'chemicalType', ''), coalesce(p_act.details->>'amountUnit', '')
        using errcode = '22023';
    end if;
    v_code := 'CHLORINE_LIQ';
  elsif v_chem ~ '(calcium|granul|powder|70%|tablet)' then
    if v_unit <> 'kg' then
      raise exception 'Granular chlorine (%) requires unit kg, got "%"',
        coalesce(p_act.details->>'chemicalType', ''), coalesce(p_act.details->>'amountUnit', '')
        using errcode = '22023';
    end if;
    v_code := 'CHLORINE_GRAN';
  else
    raise exception 'Unrecognized or missing chlorine chemicalType "%" (unit "%"): select Liquid (L) or Granules (kg)',
      coalesce(p_act.details->>'chemicalType', ''), coalesce(p_act.details->>'amountUnit', '')
      using errcode = '22023';
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = p_act.organization_id and code = v_code
    limit 1;
  if v_item_id is not null then
    insert into consumable_movements (
      organization_id, item_id, site_name, movement_type, quantity_delta,
      movement_date, activity_id, notes, created_by
    ) values (
      p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
      v_date, p_act.id, 'Auto from Chlorine Refill log', p_act.logged_by
    );
  end if;
end $$;
