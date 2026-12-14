-- 083: Follow-up tasks on job_orders & Department Head (manager) dispatch permissions
--  1. Adds `job_orders.source_activity_id` referencing `daily_activities(id)` with partial org index
--     and `guard_job_order_source_activity()` org/sample integrity check.
--  2. Allows Department Heads (`manager`) to create and update real `job_orders` (while keeping
--     real `job_orders` DELETE admin-only) across RLS policies and `guard_dept_head_real_log_changes()`.
--  3. Adds `notify_on_job_order_created()` trigger to notify assigned operators when a real
--     job order or follow-up task is dispatched.
--  4. Registers migration `083` probes in `public.setup_health_probes`.

-- 1. Link follow-up job orders back to their source activity ------------------------------------
alter table public.job_orders
  add column if not exists source_activity_id uuid references public.daily_activities(id) on delete set null;

create index if not exists job_orders_org_source_activity_idx
  on public.job_orders (organization_id, source_activity_id)
  where source_activity_id is not null;

create or replace function public.guard_job_order_source_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_act record;
begin
  if new.source_activity_id is null then
    return new;
  end if;

  select organization_id, is_sample
    into v_act
    from public.daily_activities
   where id = new.source_activity_id;

  if not found then
    raise exception 'Referenced source activity does not exist' using errcode = '23503';
  end if;

  if v_act.organization_id is distinct from new.organization_id then
    raise exception 'Source activity belongs to another organization' using errcode = '42501';
  end if;

  if coalesce(v_act.is_sample, false) and not coalesce(new.is_sample, false) then
    raise exception 'Real job order cannot reference a sample activity log' using errcode = '42501';
  end if;

  return new;
end $$;

revoke all on function public.guard_job_order_source_activity() from public, anon, authenticated;
grant execute on function public.guard_job_order_source_activity() to service_role;

drop trigger if exists trg_job_orders_source_activity_guard on public.job_orders;
create trigger trg_job_orders_source_activity_guard
  before insert or update of source_activity_id on public.job_orders
  for each row execute function public.guard_job_order_source_activity();

-- 2. Allow Department Heads (manager) to dispatch & manage real job_orders -----------------------
drop policy if exists "job_orders insert" on public.job_orders;
create policy "job_orders insert" on public.job_orders
  for insert with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'manager' and created_by = auth.uid())
    )
  );

drop policy if exists "job_orders update" on public.job_orders;
create policy "job_orders update" on public.job_orders
  for update using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (current_role_name() = 'manager' and (not is_sample or created_by = auth.uid()))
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
      or (
        not is_sample
        and current_role_name() = 'operator'
        and current_operator_id() is not null
      )
    )
  );

-- Update `guard_dept_head_real_log_changes()` preserving 058 logic while permitting manager real `job_orders` INSERT/UPDATE.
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

-- 3. Notify assigned operators when a real job order or follow-up task is dispatched ------------
create or replace function public.notify_on_job_order_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.is_sample, false) then
    return new;
  end if;

  if coalesce(cardinality(new.assigned_operator_ids), 0) = 0 then
    return new;
  end if;

  insert into public.notifications (organization_id, user_id, kind, title, body, href)
  select
    new.organization_id,
    up.id,
    case when new.source_activity_id is not null then 'job_order_followup' else 'job_order_assigned' end,
    case
      when new.source_activity_id is not null
        then 'Follow-up Task Assigned: ' || coalesce(nullif(new.jo_number, ''), 'Pending')
      else 'New Job Order Assigned: ' || coalesce(nullif(new.jo_number, ''), 'Pending')
    end,
    new.title || coalesce(' · ' || nullif(new.site_or_well, ''), ''),
    '/activities'
  from public.user_profiles up
  where up.organization_id = new.organization_id
    and up.is_active = true
    and up.operator_id is not null
    and up.operator_id = any(new.assigned_operator_ids)
    and up.id is distinct from new.created_by;

  return new;
end $$;

revoke all on function public.notify_on_job_order_created() from public, anon, authenticated;
grant execute on function public.notify_on_job_order_created() to service_role;

drop trigger if exists trg_notify_job_order_created on public.job_orders;
create trigger trg_notify_job_order_created
  after insert on public.job_orders
  for each row execute function public.notify_on_job_order_created();

-- 4. Register migration 083 probes ---------------------------------------------------------------
insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (83, 'job_orders.source_activity_id', 'column_exists',
    '{"table":"job_orders","column":"source_activity_id"}'::jsonb),
  (83, 'job_orders head dispatch policy', 'policy_with_check_ilike',
    '{"table":"job_orders","policy":"job_orders insert","pattern":"%manager%"}'::jsonb),
  (83, 'notify_on_job_order_created()', 'trigger_exists',
    '{"trigger":"trg_notify_job_order_created"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
