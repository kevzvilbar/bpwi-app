-- Migration 075: Pavia meter remark resolution fixes
--
--   1. A repair that did not return the meter to service, or a draft/flagged log, no longer resolves a remark.
--   2. Verifying or re-saving an unchanged repair or reading no longer closes a remark confirmed after it.
--   3. Undoing the repair or replacement (edit, untick, delete) reopens the remark.
--   4. `resolved_on` records the first operating day a remark no longer applies to, so past days keep it.
--   5. Confirming a day older than an already resolved remark ends where that one began.
--   6. Deleting a user who confirmed or resolved a remark is no longer blocked.
-- Safe on a database that ran either the first draft of 074 or the final 074, and safe to re-run.

alter table public.pavia_meter_remarks
  add column if not exists resolution_note text,
  add column if not exists resolved_on date;

drop trigger if exists trg_guard_pavia_meter_remark_row on public.pavia_meter_remarks;
drop trigger if exists trg_pavia_meter_remarks_guard on public.pavia_meter_remarks;
drop trigger if exists trg_resolve_pavia_meter_remarks_on_repair on public.daily_activities;
drop trigger if exists trg_resolve_pavia_meter_remarks_on_replacement on public.pavia_plant_daily_readings;
drop function if exists public.resolve_pavia_meter_remarks_on_repair();
drop function if exists public.resolve_pavia_meter_remarks_on_replacement();

alter table public.pavia_meter_remarks
  drop constraint if exists pavia_meter_remarks_resolution_chk,
  drop constraint if exists pavia_meter_remarks_resolved_via_check,
  drop constraint if exists pavia_meter_remarks_confirmed_by_fkey,
  drop constraint if exists pavia_meter_remarks_resolved_by_fkey;

update public.pavia_meter_remarks
   set resolved_via = case resolved_via when 'repair' then 'plant_meter_repair' else 'meter_replacement' end
 where resolved_via in ('repair', 'replacement');

alter table public.pavia_meter_remarks
  alter column confirmed_by drop not null,
  add constraint pavia_meter_remarks_resolved_via_check
    check (resolved_via is null or resolved_via in ('manual', 'plant_meter_repair', 'meter_replacement')),
  add constraint pavia_meter_remarks_confirmed_by_fkey
    foreign key (confirmed_by) references auth.users(id) on delete set null,
  add constraint pavia_meter_remarks_resolved_by_fkey
    foreign key (resolved_by) references auth.users(id) on delete set null;

update public.pavia_meter_remarks r
   set resolved_on = greatest(r.remark_date, coalesce(
         (select a.activity_date + 1 from public.daily_activities a where a.id = r.resolved_activity_id),
         (select d.reading_date from public.pavia_plant_daily_readings d where d.id = r.resolved_reading_id),
         (r.resolved_at at time zone 'Asia/Manila')::date))
 where r.resolved_at is not null and r.resolved_on is null;

drop index if exists public.pavia_meter_remarks_open_uidx;
create unique index if not exists pavia_meter_remarks_org_meter_open_uidx
  on public.pavia_meter_remarks (organization_id, meter_key)
  where resolved_at is null;

revoke all on public.pavia_meter_remarks from public, anon;
grant select, insert, update, delete on public.pavia_meter_remarks to authenticated;

-- Only Heads and Admins write (the first draft also let operators confirm).
drop policy if exists "pavia_meter_remarks insert" on public.pavia_meter_remarks;
drop policy if exists "pavia_meter_remarks update" on public.pavia_meter_remarks;
drop policy if exists "pavia_meter_remarks head/admin insert" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks head/admin insert" on public.pavia_meter_remarks
  for insert to authenticated
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));
drop policy if exists "pavia_meter_remarks head/admin update" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks head/admin update" on public.pavia_meter_remarks
  for update to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'))
  with check (organization_id = current_org() and current_role_name() in ('admin', 'manager'));
drop policy if exists "pavia_meter_remarks head/admin delete" on public.pavia_meter_remarks;
create policy "pavia_meter_remarks head/admin delete" on public.pavia_meter_remarks
  for delete to authenticated
  using (organization_id = current_org() and current_role_name() in ('admin', 'manager'));

create or replace function public.guard_pavia_meter_remark_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_auto boolean := current_setting('app.auto_resolving_pavia_remark', true) = 'on';
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_next date;
begin
  new.meter_key := btrim(coalesce(new.meter_key, ''));
  if new.meter_key = '' then
    raise exception 'Meter key is required for a Pavia meter remark.' using errcode = '22023';
  end if;

  if tg_op = 'INSERT' then
    new.confirmed_by := coalesce(auth.uid(), new.confirmed_by);
    new.confirmed_at := coalesce(new.confirmed_at, now());
    new.created_at := now();
    if new.resolved_at is null then
      select min(remark_date) into v_next
        from public.pavia_meter_remarks
       where organization_id = new.organization_id and meter_key = new.meter_key
         and resolved_at is not null and remark_date > new.remark_date;
      if v_next is not null then
        new.resolved_at := now();
        new.resolved_on := v_next;
      end if;
    end if;
    if new.resolved_at is not null then
      new.resolved_via := coalesce(new.resolved_via, 'manual');
      new.resolved_by := coalesce(auth.uid(), new.resolved_by);
      new.resolved_on := greatest(new.remark_date, coalesce(new.resolved_on, v_today));
    else
      new.resolved_on := null;
    end if;
  else
    new.organization_id := old.organization_id;
    -- Null is allowed through so a deleted user can be unlinked.
    if new.confirmed_by is not null then new.confirmed_by := old.confirmed_by; end if;
    new.confirmed_at := old.confirmed_at;
    new.created_at := old.created_at;
    if new.resolved_at is null then
      new.resolved_on := null;
      new.resolved_by := null;
      new.resolved_via := null;
      new.resolved_activity_id := null;
      new.resolved_reading_id := null;
      new.resolution_note := null;
    elsif old.resolved_at is null then
      if not coalesce(v_auto, false) then
        new.resolved_via := coalesce(new.resolved_via, 'manual');
        new.resolved_by := coalesce(auth.uid(), new.resolved_by);
      end if;
      new.resolved_on := greatest(new.remark_date, coalesce(new.resolved_on, v_today));
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

revoke all on function public.guard_pavia_meter_remark_row() from public, anon, authenticated;
grant execute on function public.guard_pavia_meter_remark_row() to service_role;

create trigger trg_pavia_meter_remarks_guard
  before insert or update on public.pavia_meter_remarks
  for each row execute function public.guard_pavia_meter_remark_row();

create or replace function public.pavia_repair_log_resolves(a public.daily_activities) returns boolean
language sql stable set search_path = public as $$
  select a.activity_type = 'plant_meter_repair'
     and not coalesce(a.is_sample, false)
     and a.status::text not in ('draft', 'flagged')
     and coalesce(a.details->>'returnedToService', 'Yes') <> 'No'
     and nullif(btrim(coalesce(a.details->>'meterKey', '')), '') is not null;
$$;

create or replace function public.resolve_pavia_meter_remark_on_repair() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_was boolean := false;
  v_is boolean := false;
begin
  if tg_op <> 'INSERT' then v_was := public.pavia_repair_log_resolves(old); end if;
  if tg_op <> 'DELETE' then v_is := public.pavia_repair_log_resolves(new); end if;

  if tg_op = 'UPDATE' and v_was = v_is
     and old.activity_date = new.activity_date
     and old.details->>'meterKey' is not distinct from new.details->>'meterKey' then
    return new;
  end if;

  if v_was then
    update public.pavia_meter_remarks r set resolved_at = null
     where r.resolved_activity_id = old.id
       and not exists (
         select 1 from public.pavia_meter_remarks o
          where o.organization_id = r.organization_id and o.meter_key = r.meter_key and o.resolved_at is null);
  end if;

  if v_is then
    perform set_config('app.auto_resolving_pavia_remark', 'on', true);
    -- The day of the work stays marked: the meter was down for part of it.
    update public.pavia_meter_remarks
       set resolved_at = now(),
           resolved_on = new.activity_date + 1,
           resolved_by = coalesce(auth.uid(), new.logged_by),
           resolved_via = 'plant_meter_repair',
           resolved_activity_id = new.id,
           resolution_note = coalesce(
             nullif(btrim(coalesce(new.details->>'repairAction', '')), ''),
             nullif(btrim(coalesce(new.notes, '')), ''),
             'Resolved via Plant Meter Repair activity')
     where organization_id = new.organization_id
       and meter_key = btrim(new.details->>'meterKey')
       and resolved_at is null
       and remark_date <= new.activity_date;
    perform set_config('app.auto_resolving_pavia_remark', 'off', true);
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

revoke all on function public.resolve_pavia_meter_remark_on_repair() from public, anon, authenticated;
grant execute on function public.resolve_pavia_meter_remark_on_repair() to service_role;

drop trigger if exists trg_daily_activities_resolve_pavia_meter_remark on public.daily_activities;
create trigger trg_daily_activities_resolve_pavia_meter_remark
  after insert or update on public.daily_activities
  for each row execute function public.resolve_pavia_meter_remark_on_repair();
-- Before delete: the foreign key clears `resolved_activity_id` once the row is gone.
drop trigger if exists trg_daily_activities_reopen_pavia_meter_remark on public.daily_activities;
create trigger trg_daily_activities_reopen_pavia_meter_remark
  before delete on public.daily_activities
  for each row execute function public.resolve_pavia_meter_remark_on_repair();

create or replace function public.resolve_pavia_meter_remark_on_replacement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
  v_key text;
  v_was boolean;
  v_is boolean;
  v_moved boolean := false;
begin
  if tg_op <> 'INSERT' and jsonb_typeof(old.meter_reset_flags) = 'object' then v_old := old.meter_reset_flags; end if;
  if tg_op <> 'DELETE' and jsonb_typeof(new.meter_reset_flags) = 'object' then v_new := new.meter_reset_flags; end if;
  if tg_op = 'UPDATE' then v_moved := old.reading_date <> new.reading_date; end if;

  for v_key in select jsonb_object_keys(v_old) union select jsonb_object_keys(v_new) loop
    v_was := coalesce(lower(v_old->v_key->>'replaced') = 'true', false);
    v_is := coalesce(lower(v_new->v_key->>'replaced') = 'true', false);
    if v_was = v_is and not v_moved then continue; end if;

    if v_was then
      update public.pavia_meter_remarks r set resolved_at = null
       where r.resolved_reading_id = old.id and r.meter_key = btrim(v_key)
         and not exists (
           select 1 from public.pavia_meter_remarks o
            where o.organization_id = r.organization_id and o.meter_key = r.meter_key and o.resolved_at is null);
    end if;

    if v_is then
      perform set_config('app.auto_resolving_pavia_remark', 'on', true);
      update public.pavia_meter_remarks
         set resolved_at = now(),
             resolved_on = new.reading_date,
             resolved_by = coalesce(auth.uid(), new.logged_by),
             resolved_via = 'meter_replacement',
             resolved_reading_id = new.id,
             resolution_note = 'Resolved via Meter Replaced reset on ' || new.reading_date::text
       where organization_id = new.organization_id
         and meter_key = btrim(v_key)
         and resolved_at is null
         and remark_date <= new.reading_date;
      perform set_config('app.auto_resolving_pavia_remark', 'off', true);
    end if;
  end loop;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

revoke all on function public.resolve_pavia_meter_remark_on_replacement() from public, anon, authenticated;
grant execute on function public.resolve_pavia_meter_remark_on_replacement() to service_role;

drop trigger if exists trg_pavia_daily_readings_resolve_meter_remark on public.pavia_plant_daily_readings;
create trigger trg_pavia_daily_readings_resolve_meter_remark
  after insert or update on public.pavia_plant_daily_readings
  for each row execute function public.resolve_pavia_meter_remark_on_replacement();
drop trigger if exists trg_pavia_daily_readings_reopen_meter_remark on public.pavia_plant_daily_readings;
create trigger trg_pavia_daily_readings_reopen_meter_remark
  before delete on public.pavia_plant_daily_readings
  for each row execute function public.resolve_pavia_meter_remark_on_replacement();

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
    (74, 'resolve_pavia_meter_remark_on_replacement()', to_regproc('public.resolve_pavia_meter_remark_on_replacement') is not null),
    (75, 'pavia_meter_remarks.resolved_on and reopen triggers', exists (
      select 1 from pg_trigger where tgname = 'trg_daily_activities_reopen_pavia_meter_remark')
      and exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'pavia_meter_remarks' and column_name = 'resolved_on'))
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
