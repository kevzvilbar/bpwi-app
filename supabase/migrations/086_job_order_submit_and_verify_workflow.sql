-- 086: Job Order Submit -> Verify -> Auto-Close workflow.
--  1. Allows `'submitted'` ("For Verification") in `public.job_orders.status`.
--  2. Updates `public.touch_job_orders_updated_at()` so operators can only transition open JOs
--     through `pending` / `in_progress` / `submitted` (and cannot mark `completed`, `cancelled`,
--     or reopen `completed`/`cancelled` rows — supervisors only).
--  3. Allows `scheduler` (alongside `admin`, `manager`, and assigned `operator`) to `UPDATE`
--     real `job_orders` in RLS and `guard_dept_head_real_log_changes()` strictly for Verify/Return
--     status transitions (`completed` / `in_progress`).
--  4. Adds `AFTER UPDATE OF status ON public.daily_activities` trigger
--     `sync_job_order_on_activity_review()` so verifying a linked real activity auto-closes a
--     `submitted` JO to `completed` (leaving `in_progress` Still-Down partial attempts open),
--     flagging returns it to `in_progress`, undoing returns `completed` to `submitted`, and
--     resubmitting a flagged fix moves `in_progress` back to `submitted`.
--  5. Registers `086` probes in `public.setup_health_probes`.

-- 1. Expand job_orders.status CHECK constraint ---------------------------------------------------
alter table public.job_orders drop constraint if exists job_orders_status_check;
alter table public.job_orders
  add constraint job_orders_status_check
  check (status in ('pending', 'in_progress', 'submitted', 'completed', 'cancelled'));

-- 2. Harden touch_job_orders_updated_at() preserving 071 guards + operator submit-only rules ------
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
      if old.status in ('completed', 'cancelled') and new.status is distinct from old.status then
        raise exception 'Only supervisors can reopen completed or cancelled job orders'
          using errcode = '42501';
      end if;
    end if;
    new.updated_at := now();
  end if;

  if auth.uid() is not null and current_role_name() = 'operator' then
    if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
      raise exception 'Operators must submit job orders for verification; only supervisors can mark them completed'
        using errcode = '42501';
    end if;
    if new.status = 'cancelled' and (tg_op = 'INSERT' or old.status is distinct from 'cancelled') then
      raise exception 'Only supervisors can cancel job orders'
        using errcode = '42501';
    end if;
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

-- 3. Allow schedulers to verify/return real job_orders alongside admin & manager ------------------
drop policy if exists "job_orders update" on public.job_orders;
create policy "job_orders update" on public.job_orders
  for update using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'manager' and (not is_sample or created_by = auth.uid()))
      or (not is_sample and current_role_name() = 'scheduler')
      or (
        not is_sample
        and current_role_name() = 'operator'
        and current_operator_id() is not null
        and (
          current_operator_id() = any(assigned_operator_ids)
          or cardinality(assigned_operator_ids) = 0
        )
      )
    )
  ) with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'manager' and (not is_sample or created_by = auth.uid()))
      or (not is_sample and current_role_name() = 'scheduler')
      or (
        not is_sample
        and current_role_name() = 'operator'
        and current_operator_id() is not null
      )
    )
  );

create or replace function guard_dept_head_real_log_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_old jsonb;
  v_new jsonb;
  v_key text;
  v_allowed text[];
  v_bad text[] := '{}';
  v_is_self_undo boolean := false;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;

  v_role := current_role_name();
  if v_role not in ('manager', 'scheduler') then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' and tg_table_name = 'daily_activities' then
    v_is_self_undo :=
      old.status = 'verified'
      and new.status = 'submitted'
      and old.verified_by = auth.uid()
      and old.verified_at is not null
      and old.verified_at >= now() - interval '10 minutes'
      and coalesce(old.updated_at, old.verified_at) >= now() - interval '10 minutes'
      and new.verified_by is null
      and new.verified_at is null
      and new.verified_signature_data is null;
  end if;

  if v_role = 'scheduler' then
    if tg_op = 'INSERT' then
      raise exception 'Schedulers cannot create % records', tg_table_name using errcode = '42501';
    end if;
    if tg_op = 'DELETE' then
      raise exception 'Schedulers cannot delete % records', tg_table_name using errcode = '42501';
    end if;
    if tg_table_name = 'job_orders' and not coalesce(old.is_sample, false) then
      v_allowed := array[
        'status', 'completed_at', 'tat_justification', 'verified_signature_data'
      ];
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
        raise exception 'Schedulers can only verify or return real job orders (changed: %)',
          array_to_string(v_bad, ', ')
          using errcode = '42501';
      end if;
      if new.status is distinct from old.status and new.status not in ('completed', 'in_progress') then
        raise exception 'Schedulers may only verify or return real job orders' using errcode = '42501';
      end if;
      return new;
    end if;

    if tg_table_name is distinct from 'daily_activities' or coalesce(old.is_sample, false) then
      raise exception 'Schedulers can only verify, flag, or hold photos on real activity logs; % rows are read-only',
        tg_table_name using errcode = '42501';
    end if;

    v_allowed := array[
      'status', 'verified_by', 'verified_at', 'verified_signature_data',
      'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at'
    ];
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

    if new.status is distinct from old.status and new.status not in ('verified', 'flagged') and not v_is_self_undo then
      raise exception 'Schedulers may only verify or flag real activity logs' using errcode = '42501';
    end if;

    return new;
  end if;

  -- v_role = 'manager' (department head)
  if tg_op = 'INSERT' then
    if tg_table_name = 'job_orders' then
      return new;
    end if;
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

  if tg_table_name = 'job_orders' and tg_op = 'UPDATE' then
    return new;
  end if;

  v_allowed := case tg_table_name
    when 'daily_activities' then array[
      'status', 'verified_by', 'verified_at', 'verified_signature_data',
      'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at'
    ]
    when 'accomplishment_reports' then array[
      'status', 'checked_by', 'checked_at', 'checked_by_name',
      'checked_by_title', 'checked_signature_data', 'head_remarks'
    ]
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
     and new.status not in ('verified', 'flagged')
     and not v_is_self_undo then
    raise exception 'Department heads may only verify or flag real activity logs' using errcode = '42501';
  end if;

  if tg_table_name = 'accomplishment_reports'
     and new.status is distinct from old.status
     and new.status not in ('checked', 'returned') then
    raise exception 'Department heads may only check or return real accomplishment reports' using errcode = '42501';
  end if;

  return new;
end $$;

-- 4. Auto-close/return linked job_orders when an activity review status changes -----------------
create or replace function public.sync_job_order_on_activity_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.is_sample, false) or new.job_order_id is null or new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'verified' then
    update public.job_orders
       set status = 'completed',
           completed_at = coalesce(completed_at, greatest(created_at, least(coalesce(new.completed_at, now()), now()))),
           verified_signature_data = new.verified_signature_data
     where id = new.job_order_id
       and organization_id = new.organization_id
       and not coalesce(is_sample, false)
       and status = 'submitted';
  elsif new.status = 'flagged' then
    update public.job_orders
       set status = 'in_progress',
           completed_at = null,
           verified_signature_data = null
     where id = new.job_order_id
       and organization_id = new.organization_id
       and not coalesce(is_sample, false)
       and status = 'submitted';
  elsif new.status = 'submitted' and old.status = 'verified' then
    update public.job_orders
       set status = 'submitted',
           verified_signature_data = null
     where id = new.job_order_id
       and organization_id = new.organization_id
       and not coalesce(is_sample, false)
       and status = 'completed';
  elsif new.status = 'submitted' and old.status = 'flagged' then
    update public.job_orders
       set status = 'submitted',
           completed_at = greatest(created_at, least(coalesce(new.completed_at, now()), now()))
     where id = new.job_order_id
       and organization_id = new.organization_id
       and not coalesce(is_sample, false)
       and status = 'in_progress';
  end if;

  return new;
end $$;

revoke all on function public.sync_job_order_on_activity_review() from public, anon, authenticated;
grant execute on function public.sync_job_order_on_activity_review() to service_role;

drop trigger if exists trg_daily_activities_sync_job_order_review on public.daily_activities;
create trigger trg_daily_activities_sync_job_order_review
  after update of status on public.daily_activities
  for each row execute function public.sync_job_order_on_activity_review();

-- 5. Register migration 086 probes ---------------------------------------------------------------
insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (86, 'job_orders operator submit-only guard', 'function_def_ilike',
    '{"function":"touch_job_orders_updated_at","pattern":"%must submit job orders for verification%"}'::jsonb),
  (86, 'activity review job_order auto-close trigger', 'function_def_ilike',
    '{"function":"sync_job_order_on_activity_review","pattern":"%status = ''completed''%"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
