-- 043: Harden user_profiles write policy, scheduler/department-head log boundaries, and activity date/created_at locks
--  1. Fix user_profiles "profile admin write" WITH CHECK to require current_role_name() = 'admin' on INSERT/UPDATE.
--  2. Lock created_at unconditionally and prevent non-admins from changing activity_date on daily_activities UPDATE.
--  3. Enforce README RBAC on daily_activities, job_orders, shift_handovers, and accomplishment_reports:
--     - schedulers: cannot create/delete any log rows; real job_orders, shift_handovers, and accomplishment_reports
--       are read-only; on daily_activities may only update review/photo_hold fields (verify/flag/hold).
--     - managers (department heads): real logs are read-only on INSERT/UPDATE/DELETE (same review exceptions as 035/042);
--       may create/edit/delete 24h is_sample = true rows across the four log tables.
--  4. Align RLS policies on user_profiles, daily_activities, job_orders, shift_handovers, and accomplishment_reports
--     with those boundaries as defense-in-depth alongside the triggers.

-- 1. Fix user_profiles "profile admin write" WITH CHECK ----------------------------------------------------
drop policy if exists "profile admin write" on user_profiles;
create policy "profile admin write" on user_profiles
  for all
  using (organization_id = current_org() and current_role_name() = 'admin')
  with check (organization_id = current_org() and current_role_name() = 'admin');

-- 2. Lock created_at (everyone) and activity_date (non-admins) on daily_activities UPDATE -----------------
create or replace function touch_daily_activities_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and current_role_name() not in ('admin', 'scheduler', 'manager') then
    if tg_op = 'INSERT' then
      if new.status not in ('draft', 'submitted') then
        raise exception 'Operators may only insert draft or submitted activity logs' using errcode = '42501';
      end if;
      if new.verified_by is not null or new.verified_at is not null or new.review_note is not null then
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
         or new.review_note is distinct from old.review_note then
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

  if tg_op = 'INSERT' then
    -- Authoritative server receipt timestamp; created_at retains device offline capture time.
    new.received_at := now();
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
    new.updated_at := now();
  end if;

  if not coalesce(new.is_sample, false) and new.photos_expires_at is not null then
    new.photos_expires_at := least(new.photos_expires_at, coalesce(new.created_at, now()) + interval '365 days');
  end if;

  return new;
end $$;

drop trigger if exists trg_daily_activities_updated_at on daily_activities;
create trigger trg_daily_activities_updated_at
  before insert or update on daily_activities
  for each row execute function touch_daily_activities_updated_at();

-- 3. Extend guard_dept_head_real_log_changes() to INSERT + scheduler/manager boundaries -----------------
create or replace function guard_dept_head_real_log_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_old jsonb;
  v_new jsonb;
  v_key text;
  v_allowed text[];
  v_bad text[] := '{}';
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;

  v_role := current_role_name();
  if v_role not in ('manager', 'scheduler') then
    return coalesce(new, old);
  end if;

  if v_role = 'scheduler' then
    if tg_op = 'INSERT' then
      raise exception 'Schedulers cannot create % records', tg_table_name using errcode = '42501';
    end if;
    if tg_op = 'DELETE' then
      raise exception 'Schedulers cannot delete % records', tg_table_name using errcode = '42501';
    end if;
    if tg_table_name is distinct from 'daily_activities' or coalesce(old.is_sample, false) then
      raise exception 'Schedulers can only verify, flag, or hold photos on real activity logs; % rows are read-only',
        tg_table_name using errcode = '42501';
    end if;

    v_allowed := array['status', 'verified_by', 'verified_at', 'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at'];
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    for v_key in select key from jsonb_each(v_new) loop
      if v_key = 'updated_at' then
        continue;
      end if;
      if (v_new -> v_key) is distinct from (v_old -> v_key) and not (v_key = any (v_allowed)) then
        v_bad := v_bad || v_key;
      end if;
    end loop;

    if cardinality(v_bad) > 0 then
      raise exception 'Schedulers can only verify, flag, or hold photos on real activity logs; % rows are read-only (changed: %)',
        tg_table_name, array_to_string(v_bad, ', ')
        using errcode = '42501';
    end if;

    if new.status is distinct from old.status and new.status not in ('verified', 'flagged') then
      raise exception 'Schedulers may only verify or flag real activity logs' using errcode = '42501';
    end if;

    return new;
  end if;

  -- v_role = 'manager' (department head)
  if tg_op = 'INSERT' then
    if not coalesce(new.is_sample, false) then
      raise exception 'Department heads can only create sample logs, not real records (%)', tg_table_name
        using errcode = '42501';
    end if;
    return new;
  end if;

  if coalesce(old.is_sample, false) then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    raise exception 'Department heads can only delete sample logs, not real records (%)', tg_table_name
      using errcode = '42501';
  end if;

  v_allowed := case tg_table_name
    when 'daily_activities' then array['status', 'verified_by', 'verified_at', 'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at']
    when 'accomplishment_reports' then array['status', 'checked_by', 'checked_at', 'checked_by_name', 'checked_by_title', 'head_remarks']
    else array[]::text[]
  end;

  v_old := to_jsonb(old);
  v_new := to_jsonb(new);
  for v_key in select key from jsonb_each(v_new) loop
    if v_key = 'updated_at' then
      continue;
    end if;
    if (v_new -> v_key) is distinct from (v_old -> v_key) and not (v_key = any (v_allowed)) then
      v_bad := v_bad || v_key;
    end if;
  end loop;

  if cardinality(v_bad) > 0 then
    raise exception 'Department heads can only edit sample logs; real % rows are read-only (changed: %)',
      tg_table_name, array_to_string(v_bad, ', ')
      using errcode = '42501';
  end if;

  if tg_table_name = 'daily_activities'
     and new.status is distinct from old.status
     and new.status not in ('verified', 'flagged') then
    raise exception 'Department heads may only verify or flag real activity logs' using errcode = '42501';
  end if;

  if tg_table_name = 'accomplishment_reports'
     and new.status is distinct from old.status
     and new.status not in ('checked', 'returned') then
    raise exception 'Department heads may only check or return real accomplishment reports' using errcode = '42501';
  end if;

  return new;
end $$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array['daily_activities', 'job_orders', 'shift_handovers', 'accomplishment_reports'] loop
    execute format('drop trigger if exists %I on %I', 'trg_' || tbl || '_dept_head_guard', tbl);
    execute format(
      'create trigger %I before insert or update or delete on %I for each row execute function guard_dept_head_real_log_changes()',
      'trg_' || tbl || '_dept_head_guard',
      tbl
    );
  end loop;
end $$;

-- 4. Tighten RLS policies across daily_activities, job_orders, shift_handovers, accomplishment_reports ----

-- daily_activities update & delete
drop policy if exists "daily_activities update" on daily_activities;
create policy "daily_activities update" on daily_activities
  for update using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (not is_sample and current_role_name() in ('scheduler', 'manager'))
      or (not is_sample and current_role_name() = 'operator' and logged_by = auth.uid())
      or (is_sample and current_role_name() = 'manager' and logged_by = auth.uid())
    )
  ) with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (not is_sample and current_role_name() in ('scheduler', 'manager'))
      or (not is_sample and current_role_name() = 'operator' and logged_by = auth.uid())
      or (is_sample and current_role_name() = 'manager' and logged_by = auth.uid())
    )
  );

drop policy if exists "daily_activities delete" on daily_activities;
create policy "daily_activities delete" on daily_activities
  for delete using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (is_sample and current_role_name() = 'manager' and logged_by = auth.uid())
      or (
        not is_sample
        and current_role_name() = 'operator'
        and logged_by = auth.uid()
        and status not in ('verified', 'flagged')
        and verified_at is null
      )
    )
  );

-- job_orders insert, update, delete
drop policy if exists "job_orders insert" on job_orders;
create policy "job_orders insert" on job_orders
  for insert with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'manager' and is_sample and created_by = auth.uid())
    )
  );

drop policy if exists "job_orders update" on job_orders;
create policy "job_orders update" on job_orders
  for update using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (
        not is_sample
        and current_role_name() = 'operator'
        and current_operator_id() is not null
        and (
          current_operator_id() = any(assigned_operator_ids)
          or cardinality(assigned_operator_ids) = 0
        )
      )
      or (is_sample and current_role_name() = 'manager' and created_by = auth.uid())
    )
  ) with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (
        not is_sample
        and current_role_name() = 'operator'
        and current_operator_id() is not null
      )
      or (is_sample and current_role_name() = 'manager' and created_by = auth.uid())
    )
  );

drop policy if exists "job_orders delete" on job_orders;
create policy "job_orders delete" on job_orders
  for delete using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (is_sample and current_role_name() = 'manager' and created_by = auth.uid())
    )
  );

-- shift_handovers insert, update, delete
drop policy if exists "shift_handovers write" on shift_handovers;
create policy "shift_handovers write" on shift_handovers
  for insert with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'operator' and not is_sample and created_by = auth.uid())
      or (current_role_name() = 'manager' and is_sample and created_by = auth.uid())
    )
  );

drop policy if exists "shift_handovers update" on shift_handovers;
create policy "shift_handovers update" on shift_handovers
  for update using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (not is_sample and current_role_name() = 'operator' and created_by = auth.uid())
      or (is_sample and current_role_name() = 'manager' and created_by = auth.uid())
    )
  ) with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (not is_sample and current_role_name() = 'operator' and created_by = auth.uid())
      or (is_sample and current_role_name() = 'manager' and created_by = auth.uid())
    )
  );

drop policy if exists "shift_handovers delete" on shift_handovers;
create policy "shift_handovers delete" on shift_handovers
  for delete using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (is_sample and current_role_name() = 'manager' and created_by = auth.uid())
    )
  );

-- accomplishment_reports insert, update, delete
drop policy if exists "accomplishment_reports insert" on accomplishment_reports;
create policy "accomplishment_reports insert" on accomplishment_reports
  for insert with check (
    organization_id = current_org()
    and submitted_by = auth.uid()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'operator' and not is_sample)
      or (current_role_name() = 'manager' and is_sample)
    )
  );

drop policy if exists "accomplishment_reports update" on accomplishment_reports;
create policy "accomplishment_reports update" on accomplishment_reports
  for update using (
    organization_id = current_org()
    and (
      (not is_sample and (
        current_role_name() in ('admin', 'manager')
        or (assigned_head_id = auth.uid() and submitted_by is distinct from auth.uid())
        or (current_role_name() = 'operator' and submitted_by = auth.uid() and status in ('draft', 'returned', 'submitted'))
      ))
      or (is_sample and (submitted_by = auth.uid() or current_role_name() = 'admin'))
    )
  ) with check (
    organization_id = current_org()
    and (
      (not is_sample and (
        current_role_name() in ('admin', 'manager')
        or (assigned_head_id = auth.uid() and submitted_by is distinct from auth.uid())
        or (current_role_name() = 'operator' and submitted_by = auth.uid() and status in ('draft', 'submitted'))
      ))
      or (is_sample and (submitted_by = auth.uid() or current_role_name() = 'admin'))
    )
  );

drop policy if exists "accomplishment_reports delete" on accomplishment_reports;
create policy "accomplishment_reports delete" on accomplishment_reports
  for delete using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'operator' and not is_sample and submitted_by = auth.uid() and status = 'draft')
      or (current_role_name() = 'manager' and is_sample and submitted_by = auth.uid())
    )
  );
