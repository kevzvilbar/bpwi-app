-- 053: BPWI Site Hierarchy (`parent_id`), Pumphouses, Multi-Tank Children, & Seed Alignment
--  1. Add `parent_id` and `notes` to `pm_locations` so treatment plants and service-area
--     facilities own child pumphouses, wells, EWTs, ground tanks, water tanks, and
--     sedimentation channels cleanly instead of flat prefix matching.
--  2. Expand `pm_locations_site_type_chk` to include `'pumphouse'` and
--     `pm_locations_tank_type_chk` to include `'water_tank'`.
--  3. Add `validate_pm_location_hierarchy()` trigger preventing self-parenting,
--     cross-org parents, and ancestor cycles, and normalizing legacy `'PLANT'` area_code to NULL.
--  4. Add `resolve_inventory_site_name(org_id, site_name)` walking `parent_id` up to the
--     parent facility so consumable stock (`sync_consumable_chlorine_refill`,
--     `sync_consumable_fuel_activity`) rolls up to the parent facility (and update
--     `merge_pm_location()` to re-parent children when merging duplicate sites).
--  5. Re-seed BPWI site topology idempotently across all organizations:
--     - Treatment Plants (`area_code = null`): Pavia Plant, Wakeboard Plant (parent of Wakeboard Well 1/2 & Channel)
--     - Network A (`bar_pr2_prr_dhp`): BAR (Wells 1-5 w/ Pumphouse + EWT, Phases 1-4),
--       PRR (Well 1 w/ Pumphouse + Ground Tank + Water Tank; inactive Wells 2-4 & PRR Wells 2-4 Pumphouse; Villages 1-4),
--       PR2 (Well 5 w/ Pumphouse + EWT; Well 6 w/ Pumphouse + EWT + Water Tank; Phases 1-3),
--       DHP (Entrance w/ child DHP Tank 1; DHP Tank 2; DHP Court w/ Ground Tank & inactive Pumphouse; DHP Bulk Meter; Phases 1-2)
--     - Network B (`leganes`): LEG (Bulk Water Supply, Tanks 1-3 EWT, inactive Well 2, Sites 1-5)

alter table pm_locations
  add column if not exists parent_id uuid references pm_locations(id) on delete set null,
  add column if not exists notes text;

create index if not exists pm_locations_org_parent_idx
  on pm_locations (organization_id, parent_id);

do $$
begin
  alter table pm_locations drop constraint if exists pm_locations_site_type_chk;
  alter table pm_locations
    add constraint pm_locations_site_type_chk
    check (site_type in ('plant', 'well', 'pumphouse', 'tank', 'sedimentation', 'bulk_meter', 'zone', 'yard', 'other'));

  alter table pm_locations drop constraint if exists pm_locations_tank_type_chk;
  alter table pm_locations
    add constraint pm_locations_tank_type_chk
    check (tank_type in ('ewt', 'ground', 'water_tank', 'sedimentation', 'none'));
end $$;

create or replace function validate_pm_location_hierarchy() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cur uuid;
  v_parent_org uuid;
  v_hops integer := 0;
begin
  -- Plants are not a service area; normalize legacy 'PLANT' string to NULL
  if upper(btrim(coalesce(new.area_code, ''))) = 'PLANT' then
    new.area_code := null;
  end if;

  if new.parent_id is null then
    return new;
  end if;

  if new.parent_id = new.id then
    raise exception 'A site cannot be its own parent facility.' using errcode = '22023';
  end if;

  v_cur := new.parent_id;
  while v_cur is not null and v_hops < 10 loop
    select organization_id, parent_id
      into v_parent_org, v_cur
      from pm_locations
     where id = v_cur;

    if not found then
      raise exception 'Parent site does not exist.' using errcode = '22023';
    end if;

    if v_parent_org is distinct from new.organization_id then
      raise exception 'Parent site must belong to the same organization.' using errcode = '22023';
    end if;

    if v_cur = new.id then
      raise exception 'Circular site hierarchy is not allowed.' using errcode = '22023';
    end if;

    v_hops := v_hops + 1;
  end loop;

  if v_hops >= 10 then
    raise exception 'Site hierarchy depth exceeds maximum allowed nesting.' using errcode = '22023';
  end if;

  return new;
end $$;

drop trigger if exists trg_validate_pm_location_hierarchy on pm_locations;
create trigger trg_validate_pm_location_hierarchy
  before insert or update on pm_locations
  for each row execute function validate_pm_location_hierarchy();

create or replace function resolve_inventory_site_name(p_org_id uuid, p_site_name text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_clean text;
  v_loc pm_locations%rowtype;
  v_root pm_locations%rowtype;
  v_hops integer := 0;
begin
  v_clean := nullif(btrim(coalesce(p_site_name, '')), '');
  if p_org_id is null or v_clean is null then
    return v_clean;
  end if;

  select *
    into v_loc
    from pm_locations
   where organization_id = p_org_id
     and lower(btrim(name)) = lower(v_clean)
   limit 1;

  if not found then
    return v_clean;
  end if;

  v_root := v_loc;
  while v_root.parent_id is not null and v_hops < 10 loop
    select *
      into v_root
      from pm_locations
     where id = v_root.parent_id
       and organization_id = p_org_id
     limit 1;
    exit when not found;
    v_hops := v_hops + 1;
  end loop;

  if v_root.id is distinct from v_loc.id and nullif(btrim(v_root.name), '') is not null then
    return v_root.name;
  end if;

  return coalesce(nullif(btrim(v_loc.inventory_site_name), ''), v_loc.name);
end $$;

revoke all on function resolve_inventory_site_name(uuid, text) from public, anon, authenticated;
grant execute on function resolve_inventory_site_name(uuid, text) to service_role;

create or replace function sync_consumable_chlorine_refill(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_qty numeric;
  v_chem text;
  v_unit text;
  v_code text;
  v_item_id uuid;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);
  if v_site is null then
    return;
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

create or replace function sync_consumable_fuel_activity(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_fuel_type text;
  v_fuel_source text;
  v_code text;
  v_item_id uuid;
  v_qty numeric;
  v_receipt text;
  v_stop jsonb;
  v_stop_site text;
  v_stop_qty numeric;
begin
  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);

  v_fuel_type := lower(btrim(coalesce(p_act.details->>'fuelType', '')));
  if v_fuel_type = 'gasoline' then
    v_code := 'GASOLINE';
  elsif v_fuel_type = 'diesel' then
    v_code := 'DIESEL';
  else
    raise exception 'Unrecognized fuelType "%": expected Diesel or Gasoline',
      coalesce(p_act.details->>'fuelType', '')
      using errcode = '22023';
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = p_act.organization_id and code = v_code
    limit 1;
  if v_item_id is null then
    return;
  end if;

  if p_act.activity_type = 'genset_fuel_refill' then
    v_fuel_source := coalesce(p_act.details->>'fuelSource', 'Stock Drum / Container');
    if v_site is null or v_fuel_source = 'Direct Purchase' then
      return;
    end if;
    v_qty := parse_positive_consumable_qty(p_act.details->>'litersAdded');
    if v_qty is not null then
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_qty,
        v_date, p_act.id, 'Auto from Genset Fuel Refill log', p_act.logged_by
      );
    end if;
    return;
  end if;

  if p_act.activity_type = 'genset_fuel_distribution' then
    if jsonb_typeof(p_act.details->'fuelDistributions') = 'array' then
      for v_stop in select * from jsonb_array_elements(p_act.details->'fuelDistributions') loop
        v_stop_site := resolve_inventory_site_name(p_act.organization_id, v_stop->>'destinationSite');
        v_stop_qty := parse_positive_consumable_qty(v_stop->>'liters');
        if v_stop_site is not null and v_stop_qty is not null then
          insert into consumable_movements (
            organization_id, item_id, site_name, movement_type, quantity_delta,
            movement_date, activity_id, notes, created_by
          ) values (
            p_act.organization_id, v_item_id, v_stop_site, 'activity_delivery', v_stop_qty,
            v_date, p_act.id, 'Auto from Genset Fuel Distribution log', p_act.logged_by
          );
        end if;
      end loop;
    end if;
    return;
  end if;

  if p_act.activity_type = 'genset_fuel_purchase' then
    if v_site is null then
      return;
    end if;
    v_qty := parse_positive_consumable_qty(p_act.details->>'litersPurchased');
    if v_qty is not null then
      v_receipt := nullif(btrim(coalesce(p_act.details->>'receiptNumber', '')), '');
      insert into consumable_movements (
        organization_id, item_id, site_name, movement_type, quantity_delta,
        movement_date, activity_id, reference_no, notes, created_by
      ) values (
        p_act.organization_id, v_item_id, v_site, 'activity_delivery', v_qty,
        v_date, p_act.id, v_receipt, 'Auto from Genset Fuel Purchase log', p_act.logged_by
      );
    end if;
  end if;
end $$;

revoke all on function sync_consumable_chlorine_refill(daily_activities) from public, anon, authenticated;
revoke all on function sync_consumable_fuel_activity(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chlorine_refill(daily_activities) to service_role;
grant execute on function sync_consumable_fuel_activity(daily_activities) to service_role;

create or replace function merge_pm_location(p_source_id uuid, p_target_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_src pm_locations%rowtype;
  v_tgt pm_locations%rowtype;
  v_mov_cnt integer := 0;
  v_act_cnt integer := 0;
  v_jo_cnt integer := 0;
  v_pm_cnt integer := 0;
begin
  if auth.uid() is null or current_role_name() is distinct from 'admin' then
    raise exception 'Only admins can merge saved PM locations.'
      using errcode = '42501';
  end if;

  if p_source_id is null or p_target_id is null or p_source_id = p_target_id then
    raise exception 'Select two distinct saved locations to merge.'
      using errcode = '22023';
  end if;

  v_org := current_org();

  select * into v_src
    from pm_locations
   where id = p_source_id and organization_id = v_org;
  if not found then
    raise exception 'Source location not found in current organization.'
      using errcode = '22023';
  end if;

  select * into v_tgt
    from pm_locations
   where id = p_target_id and organization_id = v_org;
  if not found then
    raise exception 'Target location not found in current organization.'
      using errcode = '22023';
  end if;

  perform set_config('app.merging_pm_location', 'on', true);

  update consumable_movements
     set site_name = v_tgt.name
   where organization_id = v_org
     and lower(btrim(site_name)) = lower(btrim(v_src.name));
  get diagnostics v_mov_cnt = row_count;

  update daily_activities
     set site_or_well = v_tgt.name
   where organization_id = v_org
     and site_or_well is not null
     and lower(btrim(site_or_well)) = lower(btrim(v_src.name));
  get diagnostics v_act_cnt = row_count;

  update job_orders
     set site_or_well = v_tgt.name
   where organization_id = v_org
     and site_or_well is not null
     and lower(btrim(site_or_well)) = lower(btrim(v_src.name));
  get diagnostics v_jo_cnt = row_count;

  update pm_tasks pm
     set locations = coalesce((
       select array_agg(elem order by first_ord)
       from (
         select
           case
             when lower(btrim(x.val)) = lower(btrim(v_src.name)) then v_tgt.name
             else x.val
           end as elem,
           min(x.ord) as first_ord
         from unnest(pm.locations) with ordinality as x(val, ord)
         group by 1
       ) dedup
     ), '{}'::text[])
   where pm.organization_id = v_org
     and exists (
       select 1 from unnest(pm.locations) as u(val)
       where lower(btrim(u.val)) = lower(btrim(v_src.name))
     );
  get diagnostics v_pm_cnt = row_count;

  -- Preserve child hierarchy when consolidating a parent facility
  update pm_locations
     set parent_id = v_tgt.id
   where organization_id = v_org
     and parent_id = p_source_id
     and id <> p_target_id;

  delete from pm_locations
   where id = p_source_id and organization_id = v_org;

  perform set_config('app.merging_pm_location', 'off', true);

  return jsonb_build_object(
    'source_name', v_src.name,
    'target_name', v_tgt.name,
    'movements_updated', v_mov_cnt,
    'activities_updated', v_act_cnt,
    'job_orders_updated', v_jo_cnt,
    'pm_tasks_updated', v_pm_cnt
  );
end $$;

revoke all on function public.merge_pm_location(uuid, uuid) from public, anon;
grant execute on function public.merge_pm_location(uuid, uuid) to authenticated;

-- Reconcile full hierarchy seed (Plants, Network A, Network B, Facilities, Children & Zones)
create or replace function seed_bpwi_site_topology(p_org_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is null then
    return;
  end if;

  -- Pass 1: Top-level Treatment Plants, Network Facilities, and Customer Zones
  insert into pm_locations (
    organization_id, name, sort_order,
    area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, parent_id
  ) values
    -- Treatment Plants (area_code = null, not a service area)
    (p_org_id, 'Pavia Plant',             1, null,  'plant',      'none',          'bar_pr2_prr_dhp', null, true,  'Balabag, Pavia, Iloilo',                           null),
    (p_org_id, 'Wakeboard Plant',         2, null,  'plant',      'none',          'bar_pr2_prr_dhp', null, true,  'Deca Wakeboard, at PRR',                           null),

    -- Network A: BAR — Sta. Barbara Resort and Residences
    (p_org_id, 'BAR Well 1',             10, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 2',             13, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 3',             16, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 4',             19, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Well 5',             22, 'BAR', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse (control room, dosing) + EWT',    null),
    (p_org_id, 'BAR Phase 1',            26, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'BAR Phase 2',            27, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'BAR Phase 3',            28, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'BAR Phase 4',            29, 'BAR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network A: PRR — Pavia Resort and Residences
    (p_org_id, 'PRR Well 1',             30, 'PRR', 'well',       'ground',        'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + ground tank + water tank',      null),
    (p_org_id, 'PRR Well 2',             34, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null),
    (p_org_id, 'PRR Well 3',             35, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null),
    (p_org_id, 'PRR Well 4',             36, 'PRR', 'well',       'none',          'bar_pr2_prr_dhp', null, false, 'Inactive deep well',                               null),
    (p_org_id, 'PRR Wells 2–4 Pumphouse',37, 'PRR', 'pumphouse',  'none',          'bar_pr2_prr_dhp', null, false, 'Inactive pumphouse serving PRR Wells 2–4',         null),
    (p_org_id, 'PRR Village 1',          38, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PRR Village 2',          39, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PRR Village 3',          40, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PRR Village 4',          41, 'PRR', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network A: PR2 — Pavia Resort and Residences 2
    (p_org_id, 'PR2 Well 5',             50, 'PR2', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + EWT',                           null),
    (p_org_id, 'PR2 Well 6',             53, 'PR2', 'well',       'ewt',           'bar_pr2_prr_dhp', null, true,  'Well + pumphouse + EWT + water tank',              null),
    (p_org_id, 'PR2 Phase 1',            57, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PR2 Phase 2',            58, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'PR2 Phase 3',            59, 'PR2', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network A: DHP — Deca Homes Pavia
    (p_org_id, 'DHP Entrance',           60, 'DHP', 'pumphouse',  'ground',        'bar_pr2_prr_dhp', null, true,  'Entrance pumphouse + Ground Tank 1',               null),
    (p_org_id, 'DHP Tank 2',             62, 'DHP', 'tank',       'ground',        'bar_pr2_prr_dhp', null, true,  'Ground tank only',                                 null),
    (p_org_id, 'DHP Court',              63, 'DHP', 'yard',       'ground',        'bar_pr2_prr_dhp', null, true,  'Ground tank + inactive pumphouse (storage)',       null),
    (p_org_id, 'DHP Bulk Meter',         66, 'DHP', 'bulk_meter', 'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'DHP Phase 1',            67, 'DHP', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),
    (p_org_id, 'DHP Phase 2',            68, 'DHP', 'zone',       'none',          'bar_pr2_prr_dhp', null, true,  null,                                               null),

    -- Network B: LEG — Deca Homes Leganes (Standalone, bulk-water supplied)
    (p_org_id, 'LEG Bulk Water Supply',  70, 'LEG', 'bulk_meter', 'none',          'leganes',         null, true,  'Bulk-water supply point',                          null),
    (p_org_id, 'LEG Tank 1',             71, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null),
    (p_org_id, 'LEG Tank 2',             72, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null),
    (p_org_id, 'LEG Tank 3',             73, 'LEG', 'tank',       'ewt',           'leganes',         null, true,  'Elevated Water Tank (EWT)',                        null),
    (p_org_id, 'LEG Well 2',             74, 'LEG', 'well',       'none',          'leganes',         null, false, 'Inactive well, nothing attached',                  null),
    (p_org_id, 'LEG Site 1',             75, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 2',             76, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 3',             77, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 4',             78, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null),
    (p_org_id, 'LEG Site 5',             79, 'LEG', 'zone',       'none',          'leganes',         null, true,  null,                                               null)
  on conflict (organization_id, lower(trim(name))) do update
    set sort_order = excluded.sort_order,
        area_code = excluded.area_code,
        site_type = excluded.site_type,
        tank_type = excluded.tank_type,
        network_group = excluded.network_group,
        inventory_site_name = excluded.inventory_site_name,
        is_active = excluded.is_active,
        notes = excluded.notes,
        parent_id = excluded.parent_id;

  -- Pass 2: Child Sub-Assets linked to Parent Facility via parent_id (stock rolls up to parent)
  with children(child_name, parent_name, sort_order, area_code, site_type, tank_type, is_active, notes) as (
    values
      -- Wakeboard Plant child sub-assets
      ('Wakeboard Well 1',      'Wakeboard Plant',  3, null,  'well',          'none',          true,  'Sub-asset well; stock rolls up to Wakeboard Plant'),
      ('Wakeboard Well 2',      'Wakeboard Plant',  4, null,  'well',          'none',          true,  'Sub-asset well; stock rolls up to Wakeboard Plant'),
      ('Wakeboard Channel',     'Wakeboard Plant',  5, null,  'sedimentation', 'sedimentation', true,  'Sedimentation channel; stock rolls up to Wakeboard Plant'),

      -- BAR Well 1-5 Pumphouses & EWTs
      ('BAR Well 1 Pumphouse',  'BAR Well 1',      11, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 1 EWT',        'BAR Well 1',      12, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 2 Pumphouse',  'BAR Well 2',      14, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 2 EWT',        'BAR Well 2',      15, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 3 Pumphouse',  'BAR Well 3',      17, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 3 EWT',        'BAR Well 3',      18, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 4 Pumphouse',  'BAR Well 4',      20, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 4 EWT',        'BAR Well 4',      21, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('BAR Well 5 Pumphouse',  'BAR Well 5',      23, 'BAR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('BAR Well 5 EWT',        'BAR Well 5',      24, 'BAR', 'tank',          'ewt',           true,  'Elevated Water Tank'),

      -- PRR Well 1 Pumphouse + Ground Tank + Water Tank
      ('PRR Well 1 Pumphouse',  'PRR Well 1',      31, 'PRR', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('PRR Well 1 Ground Tank','PRR Well 1',      32, 'PRR', 'tank',          'ground',        true,  'Ground tank'),
      ('PRR Well 1 Water Tank', 'PRR Well 1',      33, 'PRR', 'tank',          'water_tank',    true,  'Water tank'),

      -- PR2 Well 5 & Well 6 Pumphouses & Tanks
      ('PR2 Well 5 Pumphouse',  'PR2 Well 5',      51, 'PR2', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('PR2 Well 5 EWT',        'PR2 Well 5',      52, 'PR2', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('PR2 Well 6 Pumphouse',  'PR2 Well 6',      54, 'PR2', 'pumphouse',     'none',          true,  'Control room & dosing'),
      ('PR2 Well 6 EWT',        'PR2 Well 6',      55, 'PR2', 'tank',          'ewt',           true,  'Elevated Water Tank'),
      ('PR2 Well 6 Water Tank', 'PR2 Well 6',      56, 'PR2', 'tank',          'water_tank',    true,  'Water tank'),

      -- DHP Entrance -> Ground Tank 1 (keeps existing name DHP Tank 1)
      ('DHP Tank 1',            'DHP Entrance',    61, 'DHP', 'tank',          'ground',        true,  'Ground Tank 1 at DHP Entrance'),

      -- DHP Court -> Ground Tank + Inactive Pumphouse (Storage)
      ('DHP Court Ground Tank', 'DHP Court',       64, 'DHP', 'tank',          'ground',        true,  'Ground tank'),
      ('DHP Court Pumphouse',   'DHP Court',       65, 'DHP', 'pumphouse',     'none',          false, 'Inactive pumphouse (used for storage)')
  )
  insert into pm_locations (
    organization_id, name, sort_order,
    area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, parent_id
  )
  select
    p_org_id,
    c.child_name,
    c.sort_order,
    c.area_code,
    c.site_type,
    c.tank_type,
    'bar_pr2_prr_dhp',
    null,
    c.is_active,
    c.notes,
    p.id
  from children c
  join pm_locations p
    on p.organization_id = p_org_id
   and lower(trim(p.name)) = lower(trim(c.parent_name))
  on conflict (organization_id, lower(trim(name))) do update
    set sort_order = excluded.sort_order,
        area_code = excluded.area_code,
        site_type = excluded.site_type,
        tank_type = excluded.tank_type,
        network_group = excluded.network_group,
        inventory_site_name = excluded.inventory_site_name,
        is_active = excluded.is_active,
        notes = excluded.notes,
        parent_id = excluded.parent_id;
end $$;

revoke all on function seed_bpwi_site_topology(uuid) from public, anon, authenticated;
grant execute on function seed_bpwi_site_topology(uuid) to service_role;

do $$
declare
  v_org record;
begin
  for v_org in select id from organizations loop
    perform seed_bpwi_site_topology(v_org.id);
  end loop;
end $$;
