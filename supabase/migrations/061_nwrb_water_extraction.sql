-- 061: NWRB Quarterly Water Extraction Reporting (NWRB-MED-21-Ro / MED FORM 2014)
--  1. Add `nwrb_permittee_profile`, `nwrb_sources`, `nwrb_monthly_readings`,
--     `nwrb_meter_replacements`, and `nwrb_quarterly_submissions` with org-scoped RLS.
--  2. Enforce server-bound signature stamps from `user_signatures` via
--     `guard_nwrb_submission_signatures()` on `nwrb_quarterly_submissions`.
--  3. Add idempotent `seed_nwrb_sources_from_locations(uuid)` (and backfill existing orgs)
--     creating NWRB source entries for active `well` and `plant` locations (`Pavia Plant`
--     defaults to `surfacewater` + `pavia_meter_column = 'intake_raw_m3'`).
--  4. Extend `validate_daily_activity_site()` for `production_meter_reading` (wells & plants)
--     and add `sync_nwrb_reading_from_activity()` to auto-feed `nwrb_monthly_readings`
--     whenever an operator logs a real `production_meter_reading` activity.

-- 1. Permittee profile (Box 1 & default signatories) ----------------------------------------------
create table if not exists public.nwrb_permittee_profile (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  permittee_name text not null default '',
  mailing_address text not null default '',
  contact_person text not null default '',
  email text not null default '',
  tel_nos text not null default '',
  mobile_nos text not null default '',
  fax_nos text not null default '',
  default_prepared_by_name text not null default '',
  default_prepared_by_title text not null default '',
  default_submitted_by_name text not null default '',
  default_submitted_by_title text not null default '',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.nwrb_permittee_profile enable row level security;

revoke all on public.nwrb_permittee_profile from public, anon;
grant select, insert, update, delete on public.nwrb_permittee_profile to authenticated;

drop policy if exists "nwrb_permittee_profile org read" on public.nwrb_permittee_profile;
create policy "nwrb_permittee_profile org read" on public.nwrb_permittee_profile
  for select to authenticated
  using (organization_id = current_org());

drop policy if exists "nwrb_permittee_profile head write" on public.nwrb_permittee_profile;
create policy "nwrb_permittee_profile head write" on public.nwrb_permittee_profile
  for all to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'))
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

-- 2. Permitted NWRB Sources (Boxes 2 & 3 per Well / Treatment Plant) ------------------------------
create table if not exists public.nwrb_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  location_id uuid references public.pm_locations(id) on delete set null,
  source_name text not null check (length(btrim(source_name)) > 0),
  source_kind text not null default 'groundwater' check (source_kind in ('groundwater', 'surfacewater')),
  permit_type text not null default 'water_permit' check (permit_type in ('water_permit', 'conditional_water_permit')),
  permit_no text not null default '',
  purpose text not null default 'Domestic / Municipal',
  granted_lps numeric(12, 4) check (granted_lps is null or granted_lps >= 0),
  date_issued date,
  source_location text not null default '',
  nwrb_tag_no text not null default '',
  latitude text not null default '',
  longitude text not null default '',
  permittee_override text,
  meter_brand text not null default '',
  meter_serial_no text not null default '',
  meter_size text not null default '',
  is_meter_tested boolean,
  test_result text not null default '',
  date_tested date,
  testing_lab text not null default '',
  pavia_meter_column text check (
    pavia_meter_column is null
    or pavia_meter_column in ('intake_raw_m3', 'pre_mmf_m3', 'distribution_m3')
  ),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uidx_nwrb_sources_org_name
  on public.nwrb_sources (organization_id, lower(btrim(source_name)));

create index if not exists idx_nwrb_sources_org_sort
  on public.nwrb_sources (organization_id, sort_order, source_name);

alter table public.nwrb_sources enable row level security;

revoke all on public.nwrb_sources from public, anon;
grant select, insert, update, delete on public.nwrb_sources to authenticated;

drop policy if exists "nwrb_sources org read" on public.nwrb_sources;
create policy "nwrb_sources org read" on public.nwrb_sources
  for select to authenticated
  using (organization_id = current_org());

drop policy if exists "nwrb_sources head write" on public.nwrb_sources;
create policy "nwrb_sources head write" on public.nwrb_sources
  for all to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'))
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

-- 3. Monthly End-of-Month Meter Readings (Box 4: JANUARY - DECEMBER) ------------------------------
create table if not exists public.nwrb_monthly_readings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source_id uuid not null references public.nwrb_sources(id) on delete cascade,
  reading_year integer not null check (reading_year between 2000 and 2100),
  reading_month integer not null check (reading_month between 1 and 12),
  reading_date date,
  initial_m3 numeric(14, 3) check (initial_m3 is null or initial_m3 >= 0),
  final_m3 numeric(14, 3) check (final_m3 is null or final_m3 >= 0),
  consumption_m3 numeric(14, 3) check (consumption_m3 is null or consumption_m3 >= 0),
  data_source text not null default 'manual' check (data_source in ('manual', 'pavia_auto', 'activity_log')),
  activity_id uuid references public.daily_activities(id) on delete set null,
  photo_url text,
  notes text,
  logged_by uuid references auth.users(id) on delete set null,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uidx_nwrb_monthly_readings_source_ym
  on public.nwrb_monthly_readings (source_id, reading_year, reading_month);

create index if not exists idx_nwrb_monthly_readings_org_ym
  on public.nwrb_monthly_readings (organization_id, reading_year, reading_month);

alter table public.nwrb_monthly_readings enable row level security;

revoke all on public.nwrb_monthly_readings from public, anon;
grant select, insert, update, delete on public.nwrb_monthly_readings to authenticated;

drop policy if exists "nwrb_monthly_readings org read" on public.nwrb_monthly_readings;
create policy "nwrb_monthly_readings org read" on public.nwrb_monthly_readings
  for select to authenticated
  using (organization_id = current_org());

drop policy if exists "nwrb_monthly_readings field insert" on public.nwrb_monthly_readings;
create policy "nwrb_monthly_readings field insert" on public.nwrb_monthly_readings
  for insert to authenticated
  with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager', 'operator')
  );

drop policy if exists "nwrb_monthly_readings field update" on public.nwrb_monthly_readings;
create policy "nwrb_monthly_readings field update" on public.nwrb_monthly_readings
  for update to authenticated
  using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager', 'operator')
  )
  with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager', 'operator')
  );

drop policy if exists "nwrb_monthly_readings head delete" on public.nwrb_monthly_readings;
create policy "nwrb_monthly_readings head delete" on public.nwrb_monthly_readings
  for delete to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

-- 4. Production Meter Replacement History (NOTE #2 — 5-Day NWRB Reporting) ------------------------
create table if not exists public.nwrb_meter_replacements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source_id uuid not null references public.nwrb_sources(id) on delete cascade,
  date_replaced date not null,
  old_serial_no text not null default '',
  old_final_reading_m3 numeric(14, 3) check (old_final_reading_m3 is null or old_final_reading_m3 >= 0),
  new_serial_no text not null default '',
  new_initial_reading_m3 numeric(14, 3) check (new_initial_reading_m3 is null or new_initial_reading_m3 >= 0),
  reported_to_nwrb_at date,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_nwrb_meter_replacements_source_date
  on public.nwrb_meter_replacements (organization_id, source_id, date_replaced desc);

alter table public.nwrb_meter_replacements enable row level security;

revoke all on public.nwrb_meter_replacements from public, anon;
grant select, insert, update, delete on public.nwrb_meter_replacements to authenticated;

drop policy if exists "nwrb_meter_replacements org read" on public.nwrb_meter_replacements;
create policy "nwrb_meter_replacements org read" on public.nwrb_meter_replacements
  for select to authenticated
  using (organization_id = current_org());

drop policy if exists "nwrb_meter_replacements head write" on public.nwrb_meter_replacements;
create policy "nwrb_meter_replacements head write" on public.nwrb_meter_replacements
  for all to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'))
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

-- 5. Quarterly Filing Submissions & Signatory Snapshots -------------------------------------------
create table if not exists public.nwrb_quarterly_submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source_id uuid not null references public.nwrb_sources(id) on delete cascade,
  report_year integer not null check (report_year between 2000 and 2100),
  period_key text not null check (period_key in ('Q1', 'Q2', 'Q3', 'Q4', 'YTD', 'CUSTOM')),
  period_start date not null,
  period_end date not null,
  status text not null default 'draft' check (status in ('draft', 'prepared', 'submitted')),
  nwrb_ref_no text,
  submitted_date date,
  prepared_by uuid references auth.users(id) on delete set null,
  prepared_by_name text not null default '',
  prepared_by_title text not null default '',
  prepared_signature_data text,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_by_name text not null default '',
  submitted_by_title text not null default '',
  submitted_signature_data text,
  include_digital_signatures boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nwrb_submissions_prepared_sig_chk check (
    prepared_signature_data is null
    or (
      length(prepared_signature_data) <= 200000
      and prepared_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  ),
  constraint nwrb_submissions_submitted_sig_chk check (
    submitted_signature_data is null
    or (
      length(submitted_signature_data) <= 200000
      and submitted_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  )
);

create unique index if not exists uidx_nwrb_submissions_source_period
  on public.nwrb_quarterly_submissions (source_id, report_year, period_key);

create index if not exists idx_nwrb_submissions_org_year
  on public.nwrb_quarterly_submissions (organization_id, report_year, period_key);

alter table public.nwrb_quarterly_submissions enable row level security;

revoke all on public.nwrb_quarterly_submissions from public, anon;
grant select, insert, update, delete on public.nwrb_quarterly_submissions to authenticated;

drop policy if exists "nwrb_quarterly_submissions org read" on public.nwrb_quarterly_submissions;
create policy "nwrb_quarterly_submissions org read" on public.nwrb_quarterly_submissions
  for select to authenticated
  using (organization_id = current_org());

drop policy if exists "nwrb_quarterly_submissions head write" on public.nwrb_quarterly_submissions;
create policy "nwrb_quarterly_submissions head write" on public.nwrb_quarterly_submissions
  for all to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'))
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

-- Server-bound signature trigger for NWRB submissions (mirrors 059)
create or replace function public.guard_nwrb_submission_signatures() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sig text;
begin
  new.updated_at := now();

  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.prepared_signature_data is not null then
        select signature_data into v_sig
          from public.user_signatures
         where user_id = auth.uid();
        new.prepared_signature_data := v_sig;
        new.prepared_by := auth.uid();
      end if;

      if new.status = 'submitted' then
        new.submitted_by := auth.uid();
        if new.submitted_signature_data is not null then
          select signature_data into v_sig
            from public.user_signatures
           where user_id = auth.uid();
          new.submitted_signature_data := v_sig;
        end if;
      else
        new.submitted_signature_data := null;
      end if;
    elsif tg_op = 'UPDATE' then
      if new.prepared_signature_data is distinct from old.prepared_signature_data then
        if old.status = 'submitted' then
          raise exception 'NWRB prepared signature cannot be modified after submission' using errcode = '42501';
        end if;
        if new.prepared_signature_data is not null then
          select signature_data into v_sig
            from public.user_signatures
           where user_id = auth.uid();
          new.prepared_signature_data := v_sig;
          new.prepared_by := auth.uid();
        end if;
      end if;

      if new.status = 'submitted' then
        if old.status is distinct from 'submitted' then
          new.submitted_by := auth.uid();
          if new.submitted_signature_data is not null then
            select signature_data into v_sig
              from public.user_signatures
             where user_id = auth.uid();
            new.submitted_signature_data := v_sig;
          end if;
        else
          new.submitted_by := old.submitted_by;
          new.submitted_signature_data := old.submitted_signature_data;
        end if;
      else
        new.submitted_signature_data := null;
      end if;
    end if;
  end if;

  return new;
end $$;

drop trigger if exists trg_nwrb_submissions_signature_guard on public.nwrb_quarterly_submissions;
create trigger trg_nwrb_submissions_signature_guard
  before insert or update on public.nwrb_quarterly_submissions
  for each row execute function public.guard_nwrb_submission_signatures();

-- 6. Seed NWRB sources automatically from active `well` / `plant` pm_locations -------------------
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
    case when pl.site_type = 'plant' then 'surfacewater' else 'groundwater' end,
    'water_permit',
    coalesce(nullif(btrim(pl.notes), ''), ''),
    case when lower(btrim(pl.name)) = 'pavia plant' then 'intake_raw_m3' else null end,
    coalesce(pl.is_active, true),
    coalesce(pl.sort_order, 100)
  from public.pm_locations pl
  where pl.organization_id = p_org_id
    and coalesce(pl.is_active, true) = true
    and pl.site_type in ('well', 'plant')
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
  for v_org in select id from public.organizations loop
    perform public.seed_nwrb_sources_from_locations(v_org.id);
  end loop;
end $$;

-- 7. Validate & auto-sync `production_meter_reading` field activities ----------------------------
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

  if new.activity_type = 'production_meter_reading'
     and v_type not in ('well', 'plant', 'other') then
    raise exception 'Production Meter Reading requires a Well or Treatment Plant site ("%" is %).',
      v_loc.name, v_type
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

    if found and coalesce(v_loc.site_type, 'other') in ('well', 'plant') then
      insert into public.nwrb_sources (
        organization_id, location_id, source_name, source_kind, permit_type,
        source_location, pavia_meter_column, is_active, sort_order
      ) values (
        new.organization_id,
        v_loc.id,
        v_loc.name,
        case when v_loc.site_type = 'plant' then 'surfacewater' else 'groundwater' end,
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

drop trigger if exists trg_daily_activities_sync_nwrb on public.daily_activities;
create trigger trg_daily_activities_sync_nwrb
  after insert or update on public.daily_activities
  for each row execute function public.sync_nwrb_reading_from_activity();
