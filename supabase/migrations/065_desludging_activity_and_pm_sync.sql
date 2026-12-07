-- 065_desludging_activity_and_pm_sync.sql
--
-- Adds `desludging` (Clarifier & Flocculation Tank Desludging) as the single source of truth:
--   1) Restricts `desludging` field logs to Pavia Plant / Floc Tanks 1–3 / Clarifiers 1–2
--      inside `validate_daily_activity_site()` while preserving all 062 validation checks.
--   2) Auto-completes matching open PMS desludging tasks scheduled on the same activity date
--      for Floc Tanks 1–3 and Clarifiers 1–2 via `sync_desludging_pm_tasks()`, honoring
--      `enforce_operator_pm_update()` operator performer rules.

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
    if new.activity_type = 'production_meter_reading'
       and lower(btrim(v_site)) = 'wakeboard plant' then
      raise exception 'Wakeboard Plant uses well sources only — log Production Meter Readings under Wakeboard Well 1 or Wakeboard Well 2.'
        using errcode = '22023';
    end if;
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

  if new.activity_type = 'production_meter_reading' then
    if lower(btrim(v_loc.name)) = 'wakeboard plant' then
      raise exception 'Wakeboard Plant uses well sources only — log Production Meter Readings under Wakeboard Well 1 or Wakeboard Well 2.'
        using errcode = '22023';
    end if;
    if v_type not in ('well', 'plant', 'other') then
      raise exception 'Production Meter Reading requires a Well or Treatment Plant site ("%" is %).',
        v_loc.name, v_type
        using errcode = '22023';
    end if;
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

  if new.activity_type = 'desludging'
     and lower(btrim(v_loc.name)) not in (
       'pavia plant',
       'pavia plant floc tank 1',
       'pavia plant floc tank 2',
       'pavia plant floc tank 3',
       'pavia plant clarifier 1',
       'pavia plant clarifier 2'
     ) then
    raise exception 'Desludging can only be logged at Pavia Plant (Floc Tanks 1–3 or Clarifiers 1–2); got "%".', v_loc.name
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

create or replace function public.sync_desludging_pm_tasks() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_logged_units text[] := '{}';
  v_act record;
  v_unit_raw text;
  v_unit_norm text;
  v_pm record;
  v_pm_text text;
  v_m text[];
  v_body text;
  v_need_f1 boolean;
  v_need_f2 boolean;
  v_need_f3 boolean;
  v_need_c1 boolean;
  v_need_c2 boolean;
  v_has_explicit boolean;
  v_matches boolean;
  v_role text;
  v_curr_op uuid;
  v_candidate_ops uuid[];
  v_performers uuid[];
  v_op uuid;
begin
  if coalesce(new.is_sample, false) or new.activity_type <> 'desludging' then
    return new;
  end if;

  for v_act in
    select site_or_well, details
      from public.daily_activities
     where organization_id = new.organization_id
       and activity_date = new.activity_date
       and coalesce(is_sample, false) = false
       and activity_type = 'desludging'
  loop
    if jsonb_typeof(coalesce(v_act.details->'units', '[]'::jsonb)) = 'array' then
      for v_unit_raw in
        select jsonb_array_elements_text(v_act.details->'units')
      loop
        v_unit_norm := regexp_replace(lower(btrim(coalesce(v_unit_raw, ''))), '\s+', ' ', 'g');
        v_unit_norm := case
          when v_unit_norm in ('pavia plant floc tank 1', 'floc tank 1', 'flocculation tank 1', 'floc 1') then 'pavia plant floc tank 1'
          when v_unit_norm in ('pavia plant floc tank 2', 'floc tank 2', 'flocculation tank 2', 'floc 2') then 'pavia plant floc tank 2'
          when v_unit_norm in ('pavia plant floc tank 3', 'floc tank 3', 'flocculation tank 3', 'floc 3') then 'pavia plant floc tank 3'
          when v_unit_norm in ('pavia plant clarifier 1', 'clarifier 1') then 'pavia plant clarifier 1'
          when v_unit_norm in ('pavia plant clarifier 2', 'clarifier 2') then 'pavia plant clarifier 2'
          else null
        end;
        if v_unit_norm is not null and not (v_unit_norm = any(v_logged_units)) then
          v_logged_units := array_append(v_logged_units, v_unit_norm);
        end if;
      end loop;
    end if;

    v_unit_norm := regexp_replace(lower(btrim(coalesce(v_act.site_or_well, ''))), '\s+', ' ', 'g');
    v_unit_norm := case
      when v_unit_norm in ('pavia plant floc tank 1', 'floc tank 1', 'flocculation tank 1', 'floc 1') then 'pavia plant floc tank 1'
      when v_unit_norm in ('pavia plant floc tank 2', 'floc tank 2', 'flocculation tank 2', 'floc 2') then 'pavia plant floc tank 2'
      when v_unit_norm in ('pavia plant floc tank 3', 'floc tank 3', 'flocculation tank 3', 'floc 3') then 'pavia plant floc tank 3'
      when v_unit_norm in ('pavia plant clarifier 1', 'clarifier 1') then 'pavia plant clarifier 1'
      when v_unit_norm in ('pavia plant clarifier 2', 'clarifier 2') then 'pavia plant clarifier 2'
      else null
    end;
    if v_unit_norm is not null and not (v_unit_norm = any(v_logged_units)) then
      v_logged_units := array_append(v_logged_units, v_unit_norm);
    end if;
  end loop;

  if coalesce(array_length(v_logged_units, 1), 0) = 0 then
    return new;
  end if;

  v_role := current_role_name();
  v_curr_op := current_operator_id();
  if v_role = 'operator' and v_curr_op is null then
    return new;
  end if;

  select coalesce(array_agg(distinct op_id), '{}'::uuid[])
    into v_candidate_ops
    from (
      select x as op_id
        from unnest(array_prepend(new.lead_operator_id, coalesce(new.crew_operator_ids, '{}'::uuid[]))) as x
       where x is not null
    ) s
   where exists (
     select 1 from public.operators o
      where o.id = s.op_id
        and o.organization_id = new.organization_id
   );

  for v_pm in
    select *
      from public.pm_tasks
     where organization_id = new.organization_id
       and scheduled_date = new.activity_date
       and status in ('planned', 'postponed')
       and lower(coalesce(activity_type, '') || ' ' || coalesce(title, '')) ~ 'desludg'
  loop
    v_pm_text := regexp_replace(
      lower(
        coalesce(array_to_string(v_pm.locations, ' '), '') || ' ' ||
        coalesce(v_pm.title, '') || ' ' ||
        coalesce(v_pm.asset, '')
      ),
      '\s+',
      ' ',
      'g'
    );

    v_need_f1 := false;
    v_need_f2 := false;
    v_need_f3 := false;
    v_need_c1 := false;
    v_need_c2 := false;

    for v_m in
      select regexp_matches(
        v_pm_text,
        'floc(?:culation)?(?:\s*tanks?)?\s*([123](?:\s*(?:,|&|and|to|-|–)\s*[123])*)',
        'g'
      )
    loop
      v_body := v_m[1];
      if v_body ~ '1\s*(?:-|–|to)\s*3' then
        v_need_f1 := true;
        v_need_f2 := true;
        v_need_f3 := true;
      else
        if v_body ~ '1' then v_need_f1 := true; end if;
        if v_body ~ '2' then v_need_f2 := true; end if;
        if v_body ~ '3' then v_need_f3 := true; end if;
      end if;
    end loop;

    for v_m in
      select regexp_matches(
        v_pm_text,
        'clarifiers?\s*([12](?:\s*(?:,|&|and|to|-|–)\s*[12])*)',
        'g'
      )
    loop
      v_body := v_m[1];
      if v_body ~ '1\s*(?:-|–|to)\s*2' then
        v_need_c1 := true;
        v_need_c2 := true;
      else
        if v_body ~ '1' then v_need_c1 := true; end if;
        if v_body ~ '2' then v_need_c2 := true; end if;
      end if;
    end loop;

    v_has_explicit := v_need_f1 or v_need_f2 or v_need_f3 or v_need_c1 or v_need_c2;

    if v_has_explicit then
      v_matches :=
        (not v_need_f1 or 'pavia plant floc tank 1' = any(v_logged_units))
        and (not v_need_f2 or 'pavia plant floc tank 2' = any(v_logged_units))
        and (not v_need_f3 or 'pavia plant floc tank 3' = any(v_logged_units))
        and (not v_need_c1 or 'pavia plant clarifier 1' = any(v_logged_units))
        and (not v_need_c2 or 'pavia plant clarifier 2' = any(v_logged_units));
    elsif v_pm_text ~ '\yclarifier' then
      v_matches :=
        ('pavia plant clarifier 1' = any(v_logged_units))
        or ('pavia plant clarifier 2' = any(v_logged_units));
    elsif v_pm_text ~ '\yfloc' then
      v_matches :=
        ('pavia plant floc tank 1' = any(v_logged_units))
        or ('pavia plant floc tank 2' = any(v_logged_units))
        or ('pavia plant floc tank 3' = any(v_logged_units));
    else
      v_matches := true;
    end if;

    if not v_matches then
      continue;
    end if;

    v_performers := '{}'::uuid[];
    if v_role = 'operator' then
      v_performers := array_append(v_performers, v_curr_op);
      foreach v_op in array v_candidate_ops loop
        if v_op <> v_curr_op and v_op = any(coalesce(v_pm.assigned_operator_ids, '{}'::uuid[])) then
          v_performers := array_append(v_performers, v_op);
        end if;
      end loop;
    else
      v_performers := v_candidate_ops;
    end if;

    update public.pm_tasks
       set status = 'done',
           completed_at = new.activity_date,
           completed_by_operator_ids = v_performers,
           remarks = coalesce(nullif(btrim(new.notes), ''), 'Auto-completed from Desludging activity')
     where id = v_pm.id;
  end loop;

  return new;
end $$;

revoke all on function public.sync_desludging_pm_tasks() from public, anon, authenticated;
grant execute on function public.sync_desludging_pm_tasks() to service_role;

drop trigger if exists trg_daily_activities_sync_desludging_pm on public.daily_activities;
create trigger trg_daily_activities_sync_desludging_pm
  after insert or update on public.daily_activities
  for each row execute function public.sync_desludging_pm_tasks();
