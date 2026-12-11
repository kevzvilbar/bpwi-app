-- 074_pavia_meter_remarks_and_repair.sql
--
-- Pavia Plant Meter Remarks & Plant Meter Repair workflow:
--   1. Creates `public.pavia_meter_remarks` to persist head/admin-confirmed meter issues
--      (`stuck`, `damaged`, `reading_error`, `no_flow`) across operating days until resolved.
--      RLS restricts writes strictly to Heads (`manager`) and `admin`; all active org members can read.
--   2. Adds `resolve_pavia_meter_remark_on_repair()` trigger on `daily_activities` so logging
--      a real (`is_sample = false`) `plant_meter_repair` activity resolves any open remark on that meter.
--   3. Adds `resolve_pavia_meter_remark_on_replacement()` trigger on `pavia_plant_daily_readings`
--      so saving a reading with `meter_reset_flags[meter].replaced = true` resolves any open remark
--      on that meter.
--   4. Updates `validate_daily_activity_site()` so `plant_meter_repair` is scoped to Pavia Plant.
--   5. Extends `setup_health()` with migration 074 probes while preserving 073's JWT caller check.

create table if not exists public.pavia_meter_remarks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  meter_key text not null check (length(btrim(meter_key)) between 1 and 64),
  remark_date date not null,
  status text not null check (status in ('stuck', 'damaged', 'reading_error', 'no_flow')),
  note text,
  confirmed_by uuid not null references auth.users(id),
  confirmed_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id),
  resolved_via text check (resolved_via is null or resolved_via in ('manual', 'plant_meter_repair', 'meter_replacement')),
  resolved_activity_id uuid references public.daily_activities(id) on delete set null,
  resolved_reading_id uuid references public.pavia_plant_daily_readings(id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Idempotent upgrade path if an earlier draft `pavia_meter_remarks` table already existed
alter table public.pavia_meter_remarks
  add column if not exists resolution_note text;

alter table public.pavia_meter_remarks
  drop constraint if exists pavia_meter_remarks_resolution_chk;

alter table public.pavia_meter_remarks
  drop constraint if exists pavia_meter_remarks_resolved_via_check;

update public.pavia_meter_remarks
   set resolved_via = case resolved_via
     when 'repair' then 'plant_meter_repair'
     when 'replacement' then 'meter_replacement'
     else resolved_via
   end
 where resolved_via in ('repair', 'replacement');

alter table public.pavia_meter_remarks
  add constraint pavia_meter_remarks_resolved_via_check
  check (resolved_via is null or resolved_via in ('manual', 'plant_meter_repair', 'meter_replacement'));

drop index if exists public.pavia_meter_remarks_open_uidx;

create unique index if not exists pavia_meter_remarks_org_meter_open_uidx
  on public.pavia_meter_remarks (organization_id, meter_key)
  where resolved_at is null;

create index if not exists idx_pavia_meter_remarks_org_date
  on public.pavia_meter_remarks (organization_id, remark_date desc, created_at desc);

alter table public.pavia_meter_remarks enable row level security;

revoke all on public.pavia_meter_remarks from public, anon;
grant select, insert, update, delete on public.pavia_meter_remarks to authenticated;
grant all on public.pavia_meter_remarks to service_role;

-- Clean up any legacy draft policies or triggers before installing canonical Head/Admin-only policies
drop policy if exists "pavia_meter_remarks insert" on public.pavia_meter_remarks;
drop policy if exists "pavia_meter_remarks update" on public.pavia_meter_remarks;
drop trigger if exists trg_guard_pavia_meter_remark_row on public.pavia_meter_remarks;
drop trigger if exists trg_resolve_pavia_meter_remarks_on_repair on public.daily_activities;
drop trigger if exists trg_resolve_pavia_meter_remarks_on_replacement on public.pavia_plant_daily_readings;
drop function if exists public.resolve_pavia_meter_remarks_on_repair();
drop function if exists public.resolve_pavia_meter_remarks_on_replacement();

drop policy if exists "pavia_meter_remarks read" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks read" on public.pavia_meter_remarks
  for select to authenticated
  using (organization_id = current_org());

drop policy if exists "pavia_meter_remarks head/admin insert" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks head/admin insert" on public.pavia_meter_remarks
  for insert to authenticated
  with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  );

drop policy if exists "pavia_meter_remarks head/admin update" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks head/admin update" on public.pavia_meter_remarks
  for update to authenticated
  using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  )
  with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  );

drop policy if exists "pavia_meter_remarks head/admin delete" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks head/admin delete" on public.pavia_meter_remarks
  for delete to authenticated
  using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager')
  );

create or replace function public.guard_pavia_meter_remark_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.meter_key := btrim(coalesce(new.meter_key, ''));
  if new.meter_key = '' then
    raise exception 'Meter key is required for a Pavia meter remark.' using errcode = '22023';
  end if;

  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.confirmed_by := auth.uid();
    end if;
    new.confirmed_at := coalesce(new.confirmed_at, now());
    new.created_at := now();
    new.updated_at := now();
    if new.resolved_at is not null then
      new.resolved_via := coalesce(new.resolved_via, 'manual');
      if auth.uid() is not null then
        new.resolved_by := auth.uid();
      end if;
    end if;
    return new;
  end if;

  new.organization_id := old.organization_id;
  new.confirmed_by := old.confirmed_by;
  new.confirmed_at := old.confirmed_at;
  new.created_at := old.created_at;
  new.updated_at := now();

  if old.resolved_at is null and new.resolved_at is not null then
    if current_setting('app.auto_resolving_pavia_remark', true) is distinct from 'on' then
      new.resolved_via := coalesce(new.resolved_via, 'manual');
      if auth.uid() is not null then
        new.resolved_by := auth.uid();
      end if;
    end if;
  elsif new.resolved_at is null then
    new.resolved_by := null;
    new.resolved_via := null;
    new.resolved_activity_id := null;
    new.resolved_reading_id := null;
    new.resolution_note := null;
  end if;

  return new;
end $$;

revoke all on function public.guard_pavia_meter_remark_row() from public, anon, authenticated;
grant execute on function public.guard_pavia_meter_remark_row() to service_role;

drop trigger if exists trg_pavia_meter_remarks_guard on public.pavia_meter_remarks;
create trigger trg_pavia_meter_remarks_guard
  before insert or update on public.pavia_meter_remarks
  for each row execute function public.guard_pavia_meter_remark_row();

drop trigger if exists audit_pavia_meter_remarks on public.pavia_meter_remarks;
create trigger audit_pavia_meter_remarks
  after insert or update or delete on public.pavia_meter_remarks
  for each row execute function public.log_audit();

create or replace function public.resolve_pavia_meter_remark_on_repair() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_meter_key text;
  v_note text;
begin
  if coalesce(new.is_sample, false) or new.activity_type <> 'plant_meter_repair' then
    return new;
  end if;

  v_meter_key := nullif(btrim(coalesce(new.details->>'meterKey', '')), '');
  if v_meter_key is null then
    return new;
  end if;

  v_note := coalesce(
    nullif(btrim(coalesce(new.details->>'repairAction', '')), ''),
    nullif(btrim(coalesce(new.notes, '')), ''),
    'Resolved via Plant Meter Repair activity'
  );

  perform set_config('app.auto_resolving_pavia_remark', 'on', true);

  update public.pavia_meter_remarks
     set resolved_at = now(),
         resolved_by = coalesce(auth.uid(), new.logged_by),
         resolved_via = 'plant_meter_repair',
         resolved_activity_id = new.id,
         resolution_note = v_note
   where organization_id = new.organization_id
     and meter_key = v_meter_key
     and resolved_at is null
     and remark_date <= new.activity_date;

  return new;
end $$;

revoke all on function public.resolve_pavia_meter_remark_on_repair() from public, anon, authenticated;
grant execute on function public.resolve_pavia_meter_remark_on_repair() to service_role;

drop trigger if exists trg_daily_activities_resolve_pavia_meter_remark on public.daily_activities;
create trigger trg_daily_activities_resolve_pavia_meter_remark
  after insert or update on public.daily_activities
  for each row execute function public.resolve_pavia_meter_remark_on_repair();

create or replace function public.resolve_pavia_meter_remark_on_replacement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entry record;
  v_key text;
begin
  if new.meter_reset_flags is null or jsonb_typeof(new.meter_reset_flags) <> 'object' then
    return new;
  end if;

  for v_entry in
    select key, value from jsonb_each(new.meter_reset_flags)
  loop
    if jsonb_typeof(v_entry.value) = 'object'
       and lower(coalesce(v_entry.value->>'replaced', '')) = 'true' then
      v_key := nullif(btrim(v_entry.key), '');
      if v_key is not null then
        perform set_config('app.auto_resolving_pavia_remark', 'on', true);
        update public.pavia_meter_remarks
           set resolved_at = now(),
               resolved_by = coalesce(auth.uid(), new.logged_by),
               resolved_via = 'meter_replacement',
               resolved_reading_id = new.id,
               resolution_note = 'Resolved via Meter Replaced reset on ' || new.reading_date::text
         where organization_id = new.organization_id
           and meter_key = v_key
           and resolved_at is null
           and remark_date <= new.reading_date;
      end if;
    end if;
  end loop;

  return new;
end $$;

revoke all on function public.resolve_pavia_meter_remark_on_replacement() from public, anon, authenticated;
grant execute on function public.resolve_pavia_meter_remark_on_replacement() to service_role;

drop trigger if exists trg_pavia_daily_readings_resolve_meter_remark on public.pavia_plant_daily_readings;
create trigger trg_pavia_daily_readings_resolve_meter_remark
  after insert or update on public.pavia_plant_daily_readings
  for each row execute function public.resolve_pavia_meter_remark_on_replacement();

-- Scope `plant_meter_repair` to Pavia Plant while preserving all migration 065 checks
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

  if new.activity_type = 'plant_meter_repair'
     and lower(btrim(v_loc.name)) <> 'pavia plant' then
    raise exception 'Plant Meter Repair can only be logged at Pavia Plant (got "%").', v_loc.name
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

create or replace function public.setup_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_checks jsonb;
  v_cron boolean := false;
begin
  -- Allowed: the service_role key (cron), a direct database session with no API JWT (SQL Editor), or an admin.
  -- `current_user` cannot be used here: inside SECURITY DEFINER it is always the function owner.
  if not (
       coalesce(auth.role(), '') = 'service_role'
       or (auth.role() is null and auth.uid() is null and session_user = 'postgres')
     )
     and current_role_name() is distinct from 'admin' then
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
    (67, 'job_orders read scope', exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = 'job_orders' and policyname = 'job_orders read'
        and qual ilike '%assigned_operator_ids%')),
    (68, 'polymer grams conversion', coalesce(
      pg_get_functiondef(to_regproc('public.sync_consumable_chemical_dosing')) ilike '%gram%', false)),
    (69, 'enforce_chlorine_reagent_before_ppm()', to_regproc('public.enforce_chlorine_reagent_before_ppm') is not null),
    (69, 'sync_consumable_chlorine_reagent()', to_regproc('public.sync_consumable_chlorine_reagent') is not null),
    (70, 'reagent deduction warning', coalesce(
      pg_get_functiondef(to_regproc('public.sync_consumable_chlorine_reagent')) ilike '%deduction skipped%', false)),
    (71, 'job_orders completed_at guard', coalesce(
      pg_get_functiondef(to_regproc('public.touch_job_orders_updated_at')) ilike '%cannot be earlier than creation time%', false)),
    (71, 'daily_activities self-verify block', coalesce(
      pg_get_functiondef(to_regproc('public.touch_daily_activities_updated_at')) ilike '%cannot verify your own activity log%', false)),
    (71, 'list_staff_phone_numbers()', to_regproc('public.list_staff_phone_numbers') is not null
      and not has_column_privilege('authenticated', 'public.operators', 'phone_number', 'SELECT')),
    (71, 'daily_activities_gps_lat_range_chk', exists (
      select 1 from pg_constraint
      where conname = 'daily_activities_gps_lat_range_chk'
        and conrelid = 'public.daily_activities'::regclass)),
    (72, 'restructure_org_positions()', to_regproc('public.restructure_org_positions') is not null),
    (72, 'assign_user_to_position()', to_regproc('public.assign_user_to_position') is not null),
    (72, 'definer anon execute revoked', not exists (
      select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.prosecdef
        and p.prorettype <> 'trigger'::regtype
        and has_function_privilege('anon', p.oid, 'execute'))),
    (73, 'setup_health() caller check', true),
    (74, 'pavia_meter_remarks', exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'pavia_meter_remarks' and column_name = 'resolution_note')),
    (74, 'resolve_pavia_meter_remark_on_repair()', to_regproc('public.resolve_pavia_meter_remark_on_repair') is not null),
    (74, 'resolve_pavia_meter_remark_on_replacement()', to_regproc('public.resolve_pavia_meter_remark_on_replacement') is not null)
  ) as t(m, o, ok);

  begin
    v_cron := to_regclass('cron.job') is not null;
  exception when others then
    v_cron := false;
  end;

  return jsonb_build_object('checks', coalesce(v_checks, '[]'::jsonb), 'pg_cron_available', v_cron);
end $$;

revoke all on function public.setup_health() from public, anon;
grant execute on function public.setup_health() to authenticated, service_role;
