-- 069: Strict Chlorine DPD Reagent Gate on Water Quality Checks & Automatic Inventory Deduction
--
-- Operators can no longer record a Free Cl2 / chlorine residual reading (ppm / mg/L) without also
-- logging the Chlorine DPD Reagent sachets consumed (`chlorineReagentSachets >= 1`). This prevents
-- copying earlier test results without performing an actual reagent test and automatically deducts
-- `CHLORINE_REAGENT` stock (`activity_usage`, -sachets pcs) at the site's resolved inventory facility.
--
-- Applies to:
--   * water_sampling   (`details.chlorineResidual`)
--   * pump_monitoring  (`details.chlorineResidual`)
--   * chlorine_refill  (`details.chlorineResidual`) — deducts BOTH chlorine dose AND DPD reagents
--   * tank_cleaning    (`details.tankCleaning.chlorinePre` / `chlorinePost`; target dosing ppm stays unrestricted)
--
-- Legacy pre-069 rows that already contain a chlorine residual without `chlorineReagentSachets`
-- remain readable and can still be verified, flagged, or annotated on unrelated fields.

-- 1. BEFORE INSERT OR UPDATE strict reagent-to-ppm gate -----------------------------------------
create or replace function enforce_chlorine_reagent_before_ppm() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sachets_raw text;
  v_old_sachets_raw text;
  v_sachets int := 0;
  v_has_cl boolean := false;
  v_cl_changed boolean := false;
  v_sachets_changed boolean := false;
  v_new_cl text;
  v_old_cl text;
  v_new_pre text;
  v_new_post text;
  v_old_pre text;
  v_old_post text;
begin
  if new.activity_type not in ('water_sampling', 'pump_monitoring', 'chlorine_refill', 'tank_cleaning') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.activity_type is not distinct from old.activity_type
       and new.details is not distinct from old.details then
      return new;
    end if;
  end if;

  v_sachets_raw := nullif(btrim(coalesce(
    new.details->>'chlorineReagentSachets',
    new.details->'tankCleaning'->>'chlorineReagentSachets',
    ''
  )), '');

  if v_sachets_raw is not null then
    if v_sachets_raw !~ '^\d+$' then
      raise exception 'Chlorine DPD Reagent sachets used must be a whole number (0–100)'
        using errcode = '22023';
    end if;
    begin
      v_sachets := v_sachets_raw::int;
    exception when numeric_value_out_of_range then
      raise exception 'Chlorine DPD Reagent sachets used must be between 0 and 100'
        using errcode = '22023';
    end;
    if v_sachets < 0 or v_sachets > 100 then
      raise exception 'Chlorine DPD Reagent sachets used must be between 0 and 100'
        using errcode = '22023';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    v_old_sachets_raw := nullif(btrim(coalesce(
      old.details->>'chlorineReagentSachets',
      old.details->'tankCleaning'->>'chlorineReagentSachets',
      ''
    )), '');
    v_sachets_changed := v_sachets_raw is distinct from v_old_sachets_raw;
  else
    v_sachets_changed := true;
  end if;

  if new.activity_type = 'tank_cleaning' then
    v_new_pre := nullif(btrim(coalesce(
      new.details->'tankCleaning'->>'chlorinePre',
      new.details->>'chlorinePre',
      ''
    )), '');
    v_new_post := nullif(btrim(coalesce(
      new.details->'tankCleaning'->>'chlorinePost',
      new.details->>'chlorinePost',
      ''
    )), '');
    v_has_cl := (v_new_pre is not null) or (v_new_post is not null);
    if tg_op = 'INSERT' then
      v_cl_changed := v_has_cl;
    else
      v_old_pre := nullif(btrim(coalesce(
        old.details->'tankCleaning'->>'chlorinePre',
        old.details->>'chlorinePre',
        ''
      )), '');
      v_old_post := nullif(btrim(coalesce(
        old.details->'tankCleaning'->>'chlorinePost',
        old.details->>'chlorinePost',
        ''
      )), '');
      v_cl_changed := (v_new_pre is distinct from v_old_pre) or (v_new_post is distinct from v_old_post);
    end if;
  else
    v_new_cl := nullif(btrim(coalesce(new.details->>'chlorineResidual', '')), '');
    v_has_cl := v_new_cl is not null;
    if tg_op = 'INSERT' then
      v_cl_changed := v_has_cl;
    else
      v_old_cl := nullif(btrim(coalesce(old.details->>'chlorineResidual', '')), '');
      v_cl_changed := v_new_cl is distinct from v_old_cl;
    end if;
  end if;

  if v_has_cl and (v_cl_changed or v_sachets_changed) and v_sachets < 1 then
    raise exception 'Chlorine DPD Reagent sachets used (at least 1 pc) must be logged before recording chlorine residual (ppm / mg/L)'
      using errcode = '22023';
  end if;

  return new;
end $$;

drop trigger if exists trg_daily_activities_chlorine_reagent_gate on daily_activities;
create trigger trg_daily_activities_chlorine_reagent_gate
  before insert or update on daily_activities
  for each row execute function enforce_chlorine_reagent_before_ppm();

-- 2. Automatic CHLORINE_REAGENT inventory deduction helper --------------------------------------
create or replace function sync_consumable_chlorine_reagent(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_sachets_raw text;
  v_sachets int;
  v_item_id uuid;
begin
  v_sachets_raw := nullif(btrim(coalesce(
    p_act.details->>'chlorineReagentSachets',
    p_act.details->'tankCleaning'->>'chlorineReagentSachets',
    ''
  )), '');

  if v_sachets_raw is null or v_sachets_raw !~ '^\d+$' then
    return;
  end if;

  v_sachets := v_sachets_raw::int;
  if v_sachets <= 0 then
    return;
  end if;

  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);
  if v_site is null then
    return;
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = p_act.organization_id and code = 'CHLORINE_REAGENT'
    limit 1;

  if v_item_id is not null then
    insert into consumable_movements (
      organization_id, item_id, site_name, movement_type, quantity_delta,
      movement_date, activity_id, notes, created_by
    ) values (
      p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_sachets,
      v_date, p_act.id, 'Auto from Chlorine Residual Quality Check', p_act.logged_by
    );
  end if;
end $$;

revoke all on function sync_consumable_chlorine_reagent(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chlorine_reagent(daily_activities) to service_role;

-- 3. Wire water quality checks + chlorine refills into sync_consumable_inventory_from_activity()
create or replace function sync_consumable_inventory_from_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.is_sample is not distinct from old.is_sample
       and new.activity_type is not distinct from old.activity_type
       and new.activity_date is not distinct from old.activity_date
       and new.site_or_well is not distinct from old.site_or_well
       and new.details is not distinct from old.details
       and new.logged_by is not distinct from old.logged_by then
      return new;
    end if;
  end if;

  delete from consumable_movements where activity_id = new.id;

  if coalesce(new.is_sample, false) then
    return new;
  end if;

  if new.activity_type not in (
    'chlorine_refill',
    'chemical_dosing',
    'bag_filter_replacement',
    'stock_transfer',
    'genset_fuel_refill',
    'genset_fuel_distribution',
    'genset_fuel_purchase',
    'water_sampling',
    'pump_monitoring',
    'tank_cleaning'
  ) then
    return new;
  end if;

  perform seed_default_consumables(new.organization_id);

  case new.activity_type
    when 'chlorine_refill' then
      perform sync_consumable_chlorine_refill(new);
      perform sync_consumable_chlorine_reagent(new);
    when 'chemical_dosing' then
      perform sync_consumable_chemical_dosing(new);
    when 'bag_filter_replacement' then
      perform sync_consumable_bag_filter(new);
    when 'stock_transfer' then
      perform sync_consumable_stock_transfer(new);
    when 'water_sampling', 'pump_monitoring', 'tank_cleaning' then
      perform sync_consumable_chlorine_reagent(new);
    else
      perform sync_consumable_fuel_activity(new);
  end case;

  return new;
end $$;

-- 4. Extend setup_health() with migration 069 probes --------------------------------------------
create or replace function public.setup_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_checks jsonb;
  v_cron boolean := false;
begin
  if current_role_name() is distinct from 'admin' then
    raise exception 'Only admins can view setup health' using errcode = '42501';
  end if;

  select jsonb_agg(jsonb_build_object('migration', t.m, 'object', t.o, 'ok', t.ok) order by t.m, t.o)
  into v_checks
  from (values
    (53, 'pm_locations.parent_id', exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'pm_locations' and column_name = 'parent_id')),
    (55, 'resolve_genset_host_root()', to_regproc('public.resolve_genset_host_root') is not null),
    (56, 'pm_task_locations', to_regclass('public.pm_task_locations') is not null),
    (56, 'genset_assignments', to_regclass('public.genset_assignments') is not null),
    (56, 'swap_gensets()', to_regproc('public.swap_gensets') is not null),
    (59, 'user_signatures', to_regclass('public.user_signatures') is not null),
    (61, 'nwrb_sources', to_regclass('public.nwrb_sources') is not null),
    (63, 'guard_nwrb_monthly_reading()', to_regproc('public.guard_nwrb_monthly_reading') is not null),
    (64, 'nwrb_permittee_profiles', to_regclass('public.nwrb_permittee_profiles') is not null),
    (65, 'sync_desludging_pm_tasks()', to_regproc('public.sync_desludging_pm_tasks') is not null),
    (66, 'setup_health()', true),
    (69, 'enforce_chlorine_reagent_before_ppm()', to_regproc('public.enforce_chlorine_reagent_before_ppm') is not null),
    (69, 'sync_consumable_chlorine_reagent()', to_regproc('public.sync_consumable_chlorine_reagent') is not null)
  ) as t(m, o, ok);

  begin
    v_cron := to_regclass('cron.job') is not null;
  exception when others then
    v_cron := false;
  end;

  return jsonb_build_object('checks', coalesce(v_checks, '[]'::jsonb), 'pg_cron_available', v_cron);
end $$;

revoke all on function public.setup_health() from public, anon;
grant execute on function public.setup_health() to authenticated;
