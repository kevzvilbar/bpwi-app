-- 062_nwrb_wakeboard_well_only.sql
--
-- Correction for NWRB Water Extraction Reporting:
--   Wakeboard Plant uses groundwater well sources only (Wakeboard Well 1 & Wakeboard Well 2),
--   with NO surfacewater source. Among Treatment Plants, only Pavia Plant has a surfacewater
--   extraction source.
--
-- Updates:
--   1) seed_nwrb_sources_from_locations(uuid): seed active `well` locations (groundwater) and
--      `Pavia Plant` (surfacewater), excluding `Wakeboard Plant`.
--   2) Safe idempotent cleanup of any blank auto-seeded `Wakeboard Plant` row in `nwrb_sources`
--      (preserving rows if readings/permits/submissions already exist by marking inactive + groundwater).
--   3) validate_daily_activity_site(): reject `production_meter_reading` directly on `Wakeboard Plant`,
--      directing operators to log against `Wakeboard Well 1` or `Wakeboard Well 2`.
--   4) sync_nwrb_reading_from_activity(): do not auto-create or sync `Wakeboard Plant` as an NWRB source.

create or replace function public.seed_nwrb_sources_from_locations(p_org_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_inserted integer := 0;
begin
  if p_org_id is null then
    return 0;
  end if;

  if auth.uid() is not null then
    if p_org_id is distinct from current_org()
       or current_role_name() not in ('admin', 'manager') then
      raise exception 'Only organization managers or admins may seed NWRB sources.' using errcode = '42501';
    end if;
  end if;

  insert into public.nwrb_sources (
    organization_id,
    location_id,
    source_name,
    source_kind,
    permit_type,
    source_location,
    pavia_meter_column,
    is_active,
    sort_order
  )
  select
    pl.organization_id,
    pl.id,
    pl.name,
    case when lower(btrim(pl.name)) = 'pavia plant' then 'surfacewater' else 'groundwater' end,
    'water_permit',
    coalesce(nullif(btrim(pl.notes), ''), ''),
    case when lower(btrim(pl.name)) = 'pavia plant' then 'intake_raw_m3' else null end,
    coalesce(pl.is_active, true),
    coalesce(pl.sort_order, 100)
  from public.pm_locations pl
  where pl.organization_id = p_org_id
    and coalesce(pl.is_active, true) = true
    and (
      pl.site_type = 'well'
      or lower(btrim(pl.name)) = 'pavia plant'
    )
  on conflict (organization_id, lower(btrim(source_name))) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end $$;

revoke all on function public.seed_nwrb_sources_from_locations(uuid) from public, anon;
grant execute on function public.seed_nwrb_sources_from_locations(uuid) to authenticated, service_role;

do $$
declare
  v_org record;
begin
  -- Remove blank auto-seeded Wakeboard Plant rows that have no readings, replacements, or submissions
  delete from public.nwrb_sources ns
   where lower(btrim(ns.source_name)) = 'wakeboard plant'
     and btrim(coalesce(ns.permit_no, '')) = ''
     and not exists (select 1 from public.nwrb_monthly_readings r where r.source_id = ns.id)
     and not exists (select 1 from public.nwrb_meter_replacements mr where mr.source_id = ns.id)
     and not exists (select 1 from public.nwrb_quarterly_submissions qs where qs.source_id = ns.id);

  -- If any Wakeboard Plant row already holds operator/permit data, never drop data silently: deactivate it
  update public.nwrb_sources
     set is_active = false,
         source_kind = 'groundwater',
         pavia_meter_column = null,
         updated_at = now()
   where lower(btrim(source_name)) = 'wakeboard plant';

  -- Ensure active well & Pavia Plant sources exist
  for v_org in select id from public.organizations loop
    perform public.seed_nwrb_sources_from_locations(v_org.id);
  end loop;
end $$;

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

create or replace function public.sync_nwrb_reading_from_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_loc pm_locations%rowtype;
  v_source_id uuid;
  v_year integer;
  v_month integer;
  v_year_raw text;
  v_month_raw text;
  v_final_raw text;
  v_init_raw text;
  v_cons_raw text;
  v_final numeric(14, 3);
  v_initial numeric(14, 3);
  v_cons numeric(14, 3);
  v_prev_year integer;
  v_prev_month integer;
  v_photo text;
begin
  if tg_op = 'UPDATE' then
    if old.activity_type = 'production_meter_reading'
       and (coalesce(new.is_sample, false) or new.activity_type <> 'production_meter_reading') then
      update public.nwrb_monthly_readings
         set activity_id = null
       where activity_id = old.id;
    end if;
  end if;

  if coalesce(new.is_sample, false) or new.activity_type <> 'production_meter_reading' then
    return new;
  end if;

  v_site := nullif(btrim(coalesce(new.site_or_well, '')), '');
  if v_site is null and new.location_id is null then
    return new;
  end if;

  if lower(btrim(coalesce(v_site, ''))) = 'wakeboard plant' then
    return new;
  end if;

  select id into v_source_id
    from public.nwrb_sources
   where organization_id = new.organization_id
     and (
       (new.location_id is not null and location_id = new.location_id)
       or (v_site is not null and lower(btrim(source_name)) = lower(btrim(v_site)))
     )
   order by case when new.location_id is not null and location_id = new.location_id then 0 else 1 end
   limit 1;

  if v_source_id is null then
    select * into v_loc
      from public.pm_locations
     where organization_id = new.organization_id
       and (
         (new.location_id is not null and id = new.location_id)
         or (v_site is not null and lower(btrim(name)) = lower(btrim(v_site)))
       )
     limit 1;

    if found
       and (
         coalesce(v_loc.site_type, 'other') = 'well'
         or lower(btrim(v_loc.name)) = 'pavia plant'
       ) then
      insert into public.nwrb_sources (
        organization_id, location_id, source_name, source_kind, permit_type,
        source_location, pavia_meter_column, is_active, sort_order
      ) values (
        new.organization_id,
        v_loc.id,
        v_loc.name,
        case when lower(btrim(v_loc.name)) = 'pavia plant' then 'surfacewater' else 'groundwater' end,
        'water_permit',
        coalesce(nullif(btrim(v_loc.notes), ''), ''),
        case when lower(btrim(v_loc.name)) = 'pavia plant' then 'intake_raw_m3' else null end,
        coalesce(v_loc.is_active, true),
        coalesce(v_loc.sort_order, 100)
      )
      on conflict (organization_id, lower(btrim(source_name))) do update
        set location_id = coalesce(public.nwrb_sources.location_id, excluded.location_id)
      returning id into v_source_id;
    end if;
  end if;

  if v_source_id is null then
    return new;
  end if;

  v_year_raw := btrim(coalesce(new.details->>'readingYear', ''));
  if v_year_raw ~ '^[0-9]{4}$' then
    v_year := v_year_raw::integer;
  else
    v_year := extract(year from coalesce(new.activity_date, current_date))::integer;
  end if;

  v_month_raw := btrim(coalesce(new.details->>'readingMonth', ''));
  if v_month_raw ~ '^[0-9]{1,2}$' and v_month_raw::integer between 1 and 12 then
    v_month := v_month_raw::integer;
  else
    v_month := extract(month from coalesce(new.activity_date, current_date))::integer;
  end if;

  v_final_raw := btrim(coalesce(new.details->>'finalReadingM3', ''));
  v_init_raw := btrim(coalesce(new.details->>'initialReadingM3', ''));
  v_cons_raw := btrim(coalesce(new.details->>'directConsumptionM3', ''));

  v_final := case when v_final_raw ~ '^[0-9]+(\.[0-9]+)?$' then round(v_final_raw::numeric, 3) else null end;
  v_initial := case when v_init_raw ~ '^[0-9]+(\.[0-9]+)?$' then round(v_init_raw::numeric, 3) else null end;
  v_cons := case when v_cons_raw ~ '^[0-9]+(\.[0-9]+)?$' then round(v_cons_raw::numeric, 3) else null end;

  if v_final is null and v_cons is null then
    return new;
  end if;

  if v_initial is null and v_final is not null then
    if v_month = 1 then
      v_prev_year := v_year - 1;
      v_prev_month := 12;
    else
      v_prev_year := v_year;
      v_prev_month := v_month - 1;
    end if;
    select final_m3 into v_initial
      from public.nwrb_monthly_readings
     where source_id = v_source_id
       and reading_year = v_prev_year
       and reading_month = v_prev_month
     limit 1;
  end if;

  if v_cons is null and v_initial is not null and v_final is not null and v_final >= v_initial then
    v_cons := round(v_final - v_initial, 3);
  end if;

  v_photo := case
    when array_length(new.photo_urls, 1) >= 1 then new.photo_urls[1]
    else null
  end;

  insert into public.nwrb_monthly_readings (
    organization_id,
    source_id,
    reading_year,
    reading_month,
    reading_date,
    initial_m3,
    final_m3,
    consumption_m3,
    data_source,
    activity_id,
    photo_url,
    notes,
    logged_by,
    updated_at
  ) values (
    new.organization_id,
    v_source_id,
    v_year,
    v_month,
    coalesce(new.activity_date, current_date),
    v_initial,
    v_final,
    v_cons,
    'activity_log',
    new.id,
    v_photo,
    nullif(btrim(coalesce(new.details->>'note', new.notes, '')), ''),
    new.logged_by,
    now()
  )
  on conflict (source_id, reading_year, reading_month) do update
    set reading_date = excluded.reading_date,
        initial_m3 = coalesce(excluded.initial_m3, public.nwrb_monthly_readings.initial_m3),
        final_m3 = coalesce(excluded.final_m3, public.nwrb_monthly_readings.final_m3),
        consumption_m3 = coalesce(excluded.consumption_m3, public.nwrb_monthly_readings.consumption_m3),
        data_source = 'activity_log',
        activity_id = excluded.activity_id,
        photo_url = coalesce(excluded.photo_url, public.nwrb_monthly_readings.photo_url),
        notes = coalesce(excluded.notes, public.nwrb_monthly_readings.notes),
        logged_by = coalesce(excluded.logged_by, public.nwrb_monthly_readings.logged_by),
        updated_at = now();

  return new;
end $$;

revoke all on function public.sync_nwrb_reading_from_activity() from public, anon, authenticated;
grant execute on function public.sync_nwrb_reading_from_activity() to service_role;
