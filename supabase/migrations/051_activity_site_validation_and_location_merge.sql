-- 051: Server-side Activity–Site Validation Trigger & Admin Legacy Location Merge RPC
--  1. `validate_daily_activity_site()` trigger on `daily_activities` enforcing canonical
--     active/type rules in Postgres (`well_pull_out`, `water_level_monitoring`, `flushing`,
--     `chemical_dosing`, `backwash`, `bag_filter_replacement`, and customer metering zones)
--     while preserving legacy free-text sites and review/notes updates.
--  2. `merge_pm_location(p_source_id, p_target_id)` admin-only RPC to merge duplicate/legacy
--     saved location names (e.g. `Well 1 BAR` -> `BAR Well 1`) cleanly across
--     `consumable_movements`, `daily_activities`, `job_orders`, `pm_tasks`, and `pm_locations`.

create or replace function validate_daily_activity_site() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_loc pm_locations%rowtype;
  v_type text;
begin
  if current_setting('app.merging_pm_location', true) = 'on' then
    return new;
  end if;

  v_site := nullif(btrim(coalesce(new.site_or_well, '')), '');
  if v_site is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.site_or_well is not distinct from old.site_or_well
     and new.activity_type is not distinct from old.activity_type then
    return new;
  end if;

  select *
    into v_loc
    from pm_locations
   where organization_id = new.organization_id
     and lower(btrim(name)) = lower(v_site)
   limit 1;

  -- Preserve historical/unregistered free-text locations where not present in pm_locations
  if not found then
    return new;
  end if;

  if not coalesce(v_loc.is_active, true) then
    raise exception 'Site "%" is inactive and cannot be logged against.', v_loc.name
      using errcode = '22023';
  end if;

  v_type := coalesce(v_loc.site_type, 'other');

  if new.activity_type in ('well_pull_out', 'water_level_monitoring')
     and v_type not in ('well', 'other') then
    raise exception 'Activity "%" requires a Well site ("%" is %).', new.activity_type, v_loc.name, v_type
      using errcode = '22023';
  end if;

  if new.activity_type = 'flushing'
     and v_type not in ('zone', 'well', 'other') then
    raise exception 'Flushing requires a Phase, Village, Site, or Well ("%" is %).', v_loc.name, v_type
      using errcode = '22023';
  end if;

  if new.activity_type = 'chemical_dosing'
     and lower(btrim(v_loc.name)) <> 'pavia plant' then
    raise exception 'PAC & Polymer Dosing can only be logged at Pavia Plant (got "%").', v_loc.name
      using errcode = '22023';
  end if;

  if new.activity_type = 'backwash'
     and v_type not in ('plant', 'other') then
    raise exception 'Backwash requires a Treatment Plant site ("%" is %).', v_loc.name, v_type
      using errcode = '22023';
  end if;

  if new.activity_type = 'bag_filter_replacement'
     and (v_type not in ('plant', 'well', 'other') or lower(btrim(v_loc.name)) like 'wakeboard%') then
    raise exception 'Bag Filter Replacement is only valid at Pavia Plant or non-Wakeboard wells (got "%").', v_loc.name
      using errcode = '22023';
  end if;

  if new.activity_type in (
       'meter_inst',
       'meter_replacement',
       'meter_relocation',
       'meter_test',
       'meter_check_indiv',
       'reconnection',
       'disconnection'
     )
     and v_type not in ('zone', 'other') then
    raise exception 'Activity "%" requires a subdivision Phase, Village, or Site ("%" is %).',
      new.activity_type, v_loc.name, v_type
      using errcode = '22023';
  end if;

  return new;
end $$;

drop trigger if exists trg_validate_daily_activity_site on daily_activities;
create trigger trg_validate_daily_activity_site
  before insert or update on daily_activities
  for each row execute function validate_daily_activity_site();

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

  -- Move consumable inventory ledger rows first so re-syncing activities sees unified site balances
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
