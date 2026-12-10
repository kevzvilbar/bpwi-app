-- 071: Job Order completion timestamp bounds, block self-verification for all roles (including admin),
--      block active viewers from reading staff phone numbers, and enforce valid GPS coordinate bounds.
--
--  1. `touch_job_orders_updated_at()` (now BEFORE INSERT OR UPDATE on `job_orders`):
--     - Locks `created_at` on UPDATE for authenticated callers so creation time cannot be rewritten.
--     - Rejects `completed_at` earlier than `created_at - 2 minutes` or later than `now() + 10 minutes`
--       (still permits genuine offline completions logged after creation, while blocking backdated SLA gaming
--       and future timestamps).
--  2. `touch_daily_activities_updated_at()`:
--     - Extends migration 059 so NO authenticated user — including `admin` — can verify their own activity log
--       (`new.logged_by = auth.uid()` or `old.logged_by = auth.uid()`), and prevents reassigning `logged_by`
--       on existing logs.
--  3. Staff phone privacy for `viewer` role:
--     - Revokes column-level `SELECT` on `operators.phone_number` and `user_profiles.phone_number` from
--       `authenticated` (keeping `SELECT` on all other columns and preserving admin `INSERT`/`UPDATE` writes).
--     - Exposes `public.list_staff_phone_numbers()` (`SECURITY DEFINER`) which returns org phone numbers to
--       active non-viewer roles (`admin`, `scheduler`, `manager`, `operator`) and returns 0 rows to `viewer`.
--  4. GPS coordinate bounds on `daily_activities`:
--     - Scrubs any pre-existing impossible coordinates to NULL, then adds validated CHECK constraints rejecting
--       out-of-range latitudes (`< -90` or `> 90`), out-of-range longitudes (`< -180` or `> 180`), `NaN`,
--       half-pairs, and exact `(0, 0)`.
--  5. Extends `setup_health()` with probes for migration 071.
-- Idempotent.

-- 1. Job Order completion timestamp validation & created_at lock ----------------------------------
create or replace function public.touch_job_orders_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_created_at timestamptz;
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null then
      new.created_at := old.created_at;
    end if;
    if auth.uid() is not null and current_role_name() = 'operator' then
      if new.jo_number is distinct from old.jo_number
         or new.title is distinct from old.title
         or new.priority is distinct from old.priority
         or new.assigned_operator_ids is distinct from old.assigned_operator_ids
         or new.deadline is distinct from old.deadline
         or new.area_code_id is distinct from old.area_code_id then
        raise exception 'Operators can only update job order status, completion timestamp, or turnaround justification'
          using errcode = '42501';
      end if;
    end if;
    new.updated_at := now();
  end if;

  v_created_at := coalesce(new.created_at, now());

  if new.status = 'completed' and new.completed_at is null then
    new.completed_at := now();
  end if;

  if new.completed_at is not null then
    if new.completed_at < (v_created_at - interval '2 minutes') then
      raise exception 'Job order completion time (%) cannot be earlier than creation time (%)',
        new.completed_at, v_created_at
        using errcode = '22023';
    end if;
    if new.completed_at > (now() + interval '10 minutes') then
      raise exception 'Job order completion time (%) cannot be in the future',
        new.completed_at
        using errcode = '22023';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists trg_job_orders_updated_at on public.job_orders;
create trigger trg_job_orders_updated_at
  before insert or update on public.job_orders
  for each row execute function public.touch_job_orders_updated_at();

-- 2. Block self-verification for all roles (including admin) on `daily_activities` ----------------
create or replace function public.touch_daily_activities_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_manila_today date;
  v_caller_sig text;
begin
  if auth.uid() is not null and current_role_name() not in ('admin', 'scheduler', 'manager') then
    if tg_op = 'INSERT' then
      if new.status not in ('draft', 'submitted') then
        raise exception 'Operators may only insert draft or submitted activity logs' using errcode = '42501';
      end if;
      if new.verified_by is not null or new.verified_at is not null or new.review_note is not null
         or new.verified_signature_data is not null then
        raise exception 'Operators cannot set verification fields on insert' using errcode = '42501';
      end if;
      if new.logged_by is distinct from auth.uid() then
        raise exception 'Operators can only log activities under their own user ID' using errcode = '42501';
      end if;
      if coalesce(new.photo_hold, false) or new.photo_hold_by is not null or new.photo_hold_at is not null then
        raise exception 'Only supervisors can place an evidence photo hold' using errcode = '42501';
      end if;
    elsif tg_op = 'UPDATE' then
      if old.status = 'verified' then
        raise exception 'Verified activity logs cannot be modified by operators' using errcode = '42501';
      end if;
      if new.status in ('verified', 'flagged') and new.status is distinct from old.status then
        raise exception 'Only admins, schedulers, or department heads can verify or flag activities' using errcode = '42501';
      end if;
      if new.verified_by is distinct from old.verified_by
         or new.verified_at is distinct from old.verified_at
         or new.review_note is distinct from old.review_note
         or new.verified_signature_data is distinct from old.verified_signature_data then
        raise exception 'Only supervisors can modify verification fields' using errcode = '42501';
      end if;
      if new.logged_by is distinct from old.logged_by then
        raise exception 'Activity log creator cannot be reassigned' using errcode = '42501';
      end if;
      if new.photo_hold is distinct from old.photo_hold
         or new.photo_hold_by is distinct from old.photo_hold_by
         or new.photo_hold_at is distinct from old.photo_hold_at then
        raise exception 'Only supervisors can modify photo holds' using errcode = '42501';
      end if;
    end if;
  end if;

  -- Lock activity creator on UPDATE for all authenticated callers so no role can reassign `logged_by` to self-verify
  if tg_op = 'UPDATE' and auth.uid() is not null and old.logged_by is not null and new.logged_by is distinct from old.logged_by then
    raise exception 'Activity log creator cannot be reassigned' using errcode = '42501';
  end if;

  -- Bind `prepared_signature_data` strictly to caller's private profile signature and lock after submission
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.prepared_signature_data is not null then
        select signature_data into v_caller_sig
          from public.user_signatures
         where user_id = auth.uid();
        new.prepared_signature_data := v_caller_sig;
      end if;
    elsif tg_op = 'UPDATE' and new.prepared_signature_data is distinct from old.prepared_signature_data then
      if old.status not in ('draft', 'flagged') then
        raise exception 'Prepared signature cannot be modified after submission' using errcode = '42501';
      end if;
      if old.logged_by is distinct from auth.uid() then
        raise exception 'Only the activity creator can update the prepared signature' using errcode = '42501';
      end if;
      if new.prepared_signature_data is not null then
        select signature_data into v_caller_sig
          from public.user_signatures
         where user_id = auth.uid();
        new.prepared_signature_data := v_caller_sig;
      end if;
    end if;
  end if;

  -- Server-bind `verified_by` and `verified_signature_data` from caller's `user_signatures`, blocking self-verification
  if new.status = 'verified' then
    if tg_op = 'INSERT' or old.status is distinct from 'verified' then
      if auth.uid() is not null then
        if new.logged_by = auth.uid() or (tg_op = 'UPDATE' and old.logged_by = auth.uid()) then
          raise exception 'You cannot verify your own activity log' using errcode = '42501';
        end if;
        new.verified_by := auth.uid();
        select signature_data into new.verified_signature_data
          from public.user_signatures
         where user_id = auth.uid();
      end if;
    else
      new.verified_by := old.verified_by;
      new.verified_signature_data := old.verified_signature_data;
    end if;
  else
    new.verified_signature_data := null;
  end if;

  if tg_op = 'INSERT' then
    new.received_at := now();
    if auth.uid() is not null
       and current_role_name() is distinct from 'admin'
       and not coalesce(new.is_sample, false) then
      v_manila_today := (now() at time zone 'Asia/Manila')::date;
      if new.activity_date < (v_manila_today - 14) or new.activity_date > v_manila_today then
        raise exception 'Activity date (%) must be within the last 14 days and not in the future (Manila date %)',
          new.activity_date, v_manila_today
          using errcode = '22023';
      end if;
    end if;
    if not coalesce(new.is_sample, false)
       and new.activity_type in ('meter_test', 'leak_repair')
       and (coalesce(array_length(new.photo_urls, 1), 0) > 0 or coalesce(array_length(new.photo_storage_paths, 1), 0) > 0)
       and new.photos_expires_at is null then
      new.photos_expires_at := now() + interval '180 days';
    end if;
  elsif tg_op = 'UPDATE' then
    new.received_at := old.received_at;
    new.created_at := old.created_at;
    if auth.uid() is not null
       and current_role_name() is distinct from 'admin'
       and new.activity_date is distinct from old.activity_date then
      raise exception 'Only admins can change activity_date after submission' using errcode = '42501';
    end if;

    -- Record an immutable revision snapshot when a flagged log is edited & resubmitted
    if old.status = 'flagged'
       and new.status = 'submitted'
       and (
         new.status is distinct from old.status
         or new.details is distinct from old.details
         or new.notes is distinct from old.notes
         or new.site_or_well is distinct from old.site_or_well
       ) then
      new.revision_count := coalesce(old.revision_count, 0) + 1;
      new.resubmitted_at := now();
      insert into daily_activity_revisions (
        organization_id,
        activity_id,
        revision_no,
        edited_by,
        previous_status,
        previous_review_note,
        previous_site_or_well,
        previous_notes,
        previous_details
      ) values (
        old.organization_id,
        old.id,
        new.revision_count,
        auth.uid(),
        old.status,
        old.review_note,
        old.site_or_well,
        old.notes,
        coalesce(old.details, '{}'::jsonb)
      ) on conflict (activity_id, revision_no) do nothing;
    else
      if auth.uid() is not null and current_role_name() is distinct from 'admin' then
        new.revision_count := coalesce(old.revision_count, 0);
        new.resubmitted_at := old.resubmitted_at;
      end if;
    end if;

    new.updated_at := now();
  end if;

  if not coalesce(new.is_sample, false) and new.photos_expires_at is not null then
    new.photos_expires_at := least(new.photos_expires_at, coalesce(new.created_at, now()) + interval '365 days');
  end if;

  return new;
end $$;

-- 3. Staff phone privacy: hide `phone_number` from `viewer` at the database layer -----------------
revoke select on public.operators from public, anon, authenticated;
grant select (
  id,
  organization_id,
  legacy_key,
  employee_code,
  full_name,
  position,
  default_station,
  sort_order,
  is_active,
  department_head_id
) on public.operators to authenticated;

revoke select on public.user_profiles from public, anon, authenticated;
grant select (
  id,
  organization_id,
  full_name,
  role,
  is_active,
  operator_id,
  job_title,
  can_approve
) on public.user_profiles to authenticated;

create or replace function public.list_staff_phone_numbers()
returns table (
  entity_type text,
  entity_id uuid,
  phone_number text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid := current_org();
  v_role app_role := current_role_name();
begin
  if v_org is null or v_role is null or v_role = 'viewer' then
    return;
  end if;

  return query
    select 'operator'::text, o.id, o.phone_number
      from public.operators o
     where o.organization_id = v_org
       and o.phone_number is not null
    union all
    select 'user_profile'::text, u.id, u.phone_number
      from public.user_profiles u
     where u.organization_id = v_org
       and u.phone_number is not null;
end $$;

revoke all on function public.list_staff_phone_numbers() from public, anon;
grant execute on function public.list_staff_phone_numbers() to authenticated;

-- 4. GPS coordinate bounds on `daily_activities` --------------------------------------------------
update public.daily_activities
   set gps_lat = null,
       gps_lng = null
 where (gps_lat is not null and (gps_lat = 'NaN'::numeric or gps_lat < -90 or gps_lat > 90))
    or (gps_lng is not null and (gps_lng = 'NaN'::numeric or gps_lng < -180 or gps_lng > 180))
    or ((gps_lat is null) <> (gps_lng is null))
    or (gps_lat = 0 and gps_lng = 0);

alter table public.daily_activities drop constraint if exists daily_activities_gps_lat_range_chk;
alter table public.daily_activities
  add constraint daily_activities_gps_lat_range_chk check (
    gps_lat is null or (gps_lat <> 'NaN'::numeric and gps_lat >= -90 and gps_lat <= 90)
  );

alter table public.daily_activities drop constraint if exists daily_activities_gps_lng_range_chk;
alter table public.daily_activities
  add constraint daily_activities_gps_lng_range_chk check (
    gps_lng is null or (gps_lng <> 'NaN'::numeric and gps_lng >= -180 and gps_lng <= 180)
  );

alter table public.daily_activities drop constraint if exists daily_activities_gps_pair_chk;
alter table public.daily_activities
  add constraint daily_activities_gps_pair_chk check (
    (gps_lat is null) = (gps_lng is null)
    and not (gps_lat = 0 and gps_lng = 0)
  );

-- 5. Extend `setup_health()` with migration 071 probes --------------------------------------------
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
        and conrelid = 'public.daily_activities'::regclass))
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
