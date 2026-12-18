-- 092: Centralized SQL role capability helpers + trigger bug fixes
--
-- 1. Defines shared `STABLE` `SQL` capability helpers (`public.can_*()`) as the single SQL source
--    of truth for role/grant checks, matching `computePermissions()` in `lib/permissions.ts`:
--      - can_edit_schedule(date), can_generate_schedule(), can_approve_requests(),
--        can_propose_requests(date), can_close_pm(date), can_log_activity(),
--        can_log_sample_activity(), can_verify_activity(), can_dispatch_job_orders(),
--        can_view_org_chart(), can_edit_org_chart(), can_restructure_org_chart(),
--        can_manage_gensets(), can_manage_nwrb_sources(), can_send_accomplishment_nudge(),
--        can_access_setup().
-- 2. Refactors duplicated inline role checks in `SECURITY DEFINER` RPCs and triggers to call the
--    shared helpers (`create_bulk_job_orders`, `update_org_chart_meta`,
--    `seed_nwrb_sources_from_locations`, `transfer_genset`, `swap_gensets`,
--    `send_accomplishment_nudge`, `touch_daily_activities_updated_at`).
-- 3. Fixes two production trigger regressions uncovered when removing stale migration replays:
--    a) `guard_dept_head_real_log_changes()` (091) evaluated `new.pm_task_id` in the same `IF`
--       clause as `tg_table_name = 'daily_activities'`, crashing department-head updates on
--       `accomplishment_reports` with `record "new" has no field "pm_task_id"`. Now reads
--       `status` and `pm_task_id` safely from `v_old`/`v_new` JSONB inside nested table checks.
--    b) `notify_on_accomplishment_report()` (078) dropped `034`'s `is_sample` early-return guard,
--       causing sample accomplishment reports to fire real notifications. Restores the early
--       return for sample rows.
-- 4. Updates probe 88 and registers migration 92 probes in `public.setup_health_probes`.

-- ============================================================================
-- 1. Centralized role capability helpers (SECURITY INVOKER, STABLE, SQL)
-- ============================================================================

create or replace function public.can_edit_schedule(p_date date default null) returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'scheduler'), false)
      or has_edit_grant(p_date)
$$;

create or replace function public.can_generate_schedule() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'scheduler'), false)
$$;

create or replace function public.can_approve_requests() returns boolean
language sql stable set search_path = public as $$
  select is_approver()
$$;

create or replace function public.can_propose_requests(p_date date default null) returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() = 'manager', false)
     and not has_edit_grant(p_date)
$$;

create or replace function public.can_close_pm(p_date date default null) returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'scheduler', 'operator'), false)
      or has_edit_grant(p_date)
$$;

create or replace function public.can_log_activity() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'operator'), false)
$$;

create or replace function public.can_log_sample_activity() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'manager'), false)
$$;

create or replace function public.can_verify_activity() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'scheduler', 'manager'), false)
$$;

create or replace function public.can_dispatch_job_orders() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'manager'), false)
$$;

create or replace function public.can_view_org_chart() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'scheduler', 'manager'), false)
$$;

create or replace function public.can_edit_org_chart() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'manager'), false)
$$;

create or replace function public.can_restructure_org_chart() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() = 'admin', false)
$$;

create or replace function public.can_manage_gensets() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'scheduler'), false)
      or has_edit_grant()
$$;

create or replace function public.can_manage_nwrb_sources() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'manager'), false)
$$;

create or replace function public.can_send_accomplishment_nudge() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() in ('admin', 'manager', 'scheduler'), false)
      or is_approver()
$$;

create or replace function public.can_access_setup() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_role_name() = 'admin', false)
$$;

revoke all on function public.can_edit_schedule(date) from public, anon;
revoke all on function public.can_generate_schedule() from public, anon;
revoke all on function public.can_approve_requests() from public, anon;
revoke all on function public.can_propose_requests(date) from public, anon;
revoke all on function public.can_close_pm(date) from public, anon;
revoke all on function public.can_log_activity() from public, anon;
revoke all on function public.can_log_sample_activity() from public, anon;
revoke all on function public.can_verify_activity() from public, anon;
revoke all on function public.can_dispatch_job_orders() from public, anon;
revoke all on function public.can_view_org_chart() from public, anon;
revoke all on function public.can_edit_org_chart() from public, anon;
revoke all on function public.can_restructure_org_chart() from public, anon;
revoke all on function public.can_manage_gensets() from public, anon;
revoke all on function public.can_manage_nwrb_sources() from public, anon;
revoke all on function public.can_send_accomplishment_nudge() from public, anon;
revoke all on function public.can_access_setup() from public, anon;

grant execute on function public.can_edit_schedule(date) to authenticated, service_role;
grant execute on function public.can_generate_schedule() to authenticated, service_role;
grant execute on function public.can_approve_requests() to authenticated, service_role;
grant execute on function public.can_propose_requests(date) to authenticated, service_role;
grant execute on function public.can_close_pm(date) to authenticated, service_role;
grant execute on function public.can_log_activity() to authenticated, service_role;
grant execute on function public.can_log_sample_activity() to authenticated, service_role;
grant execute on function public.can_verify_activity() to authenticated, service_role;
grant execute on function public.can_dispatch_job_orders() to authenticated, service_role;
grant execute on function public.can_view_org_chart() to authenticated, service_role;
grant execute on function public.can_edit_org_chart() to authenticated, service_role;
grant execute on function public.can_restructure_org_chart() to authenticated, service_role;
grant execute on function public.can_manage_gensets() to authenticated, service_role;
grant execute on function public.can_manage_nwrb_sources() to authenticated, service_role;
grant execute on function public.can_send_accomplishment_nudge() to authenticated, service_role;
grant execute on function public.can_access_setup() to authenticated, service_role;

-- ============================================================================
-- 2. Refactor SECURITY DEFINER RPCs to use centralized capability helpers
-- ============================================================================

create or replace function public.create_bulk_job_orders(
  p_rows jsonb,
  p_activity_type text,
  p_batch_label text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_row jsonb;
  v_raw_area text;
  v_area_id uuid;
  v_op_ids uuid[];
  v_inserted public.job_orders%rowtype;
  v_created jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_created_ids uuid[] := '{}'::uuid[];
  v_jo_number text;
begin
  v_org_id := current_org();
  -- Same capability the `job_orders insert` policy allows for real job orders (083): admin and manager.
  if v_uid is null or v_org_id is null or not can_dispatch_job_orders() then
    raise exception 'Permission denied' using errcode = '42501';
  end if;

  if p_activity_type not in ('disconnection', 'reconnection') then
    raise exception 'Bulk import only supports disconnection and reconnection job orders'
      using errcode = '22023';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 300 then
    raise exception 'Bulk import requires between 1 and 300 rows' using errcode = '22023';
  end if;

  perform set_config('bpwi.suppress_jo_insert_notify', 'on', true);

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_jo_number := btrim(coalesce(v_row->>'jo_number', ''));
    begin
      v_raw_area := nullif(btrim(coalesce(v_row->>'area_code_id', '')), '');
      if v_raw_area is not null then
        select id into v_area_id
          from public.area_codes
         where id = v_raw_area::uuid
           and organization_id = v_org_id;
        if v_area_id is null then
          raise exception 'Invalid area_code_id for organization' using errcode = '22023';
        end if;
      else
        v_area_id := null;
      end if;

      select coalesce(array_agg(distinct o.id), '{}'::uuid[])
        into v_op_ids
        from jsonb_array_elements_text(coalesce(v_row->'assigned_operator_ids', '[]'::jsonb)) as elem(val)
        join public.operators o
          on o.id = nullif(btrim(elem.val), '')::uuid
         and o.organization_id = v_org_id;

      insert into public.job_orders (
        organization_id,
        jo_number,
        title,
        activity_type,
        priority,
        area_code_id,
        site_or_well,
        block_lot,
        account_number,
        account_name,
        contact_number,
        description,
        assigned_operator_ids,
        deadline,
        estimated_hours,
        status,
        created_by,
        prepared_signature_data,
        is_sample
      ) values (
        v_org_id,
        v_jo_number,
        coalesce(nullif(btrim(coalesce(v_row->>'title', '')), ''), initcap(p_activity_type)),
        p_activity_type,
        coalesce(nullif(btrim(coalesce(v_row->>'priority', '')), ''), 'medium'),
        v_area_id,
        nullif(btrim(coalesce(v_row->>'site_or_well', '')), ''),
        nullif(btrim(coalesce(v_row->>'block_lot', '')), ''),
        nullif(btrim(coalesce(v_row->>'account_number', '')), ''),
        nullif(btrim(coalesce(v_row->>'account_name', '')), ''),
        nullif(btrim(coalesce(v_row->>'contact_number', '')), ''),
        nullif(btrim(coalesce(v_row->>'description', '')), ''),
        v_op_ids,
        nullif(btrim(coalesce(v_row->>'deadline', '')), '')::timestamptz,
        coalesce(nullif(btrim(coalesce(v_row->>'estimated_hours', '')), '')::numeric, 24),
        'pending',
        v_uid,
        nullif(btrim(coalesce(v_row->>'prepared_signature_data', '')), ''),
        false
      )
      returning * into v_inserted;

      v_created := v_created || jsonb_build_array(
        to_jsonb(v_inserted) - 'prepared_signature_data' - 'verified_signature_data'
      );
      v_created_ids := v_created_ids || v_inserted.id;
    exception
      when unique_violation then
        v_failed := v_failed || jsonb_build_array(
          jsonb_build_object('joNumber', v_jo_number, 'error', 'JO number already exists')
        );
      when others then
        v_failed := v_failed || jsonb_build_array(
          jsonb_build_object('joNumber', v_jo_number, 'error', sqlerrm)
        );
    end;
  end loop;

  if cardinality(v_created_ids) > 0 then
    with assigned as (
      select
        op_id,
        coalesce(ac.code, 'General') as area_label,
        count(*)::int as cnt
      from public.job_orders jo
      cross join lateral unnest(jo.assigned_operator_ids) as op_id
      left join public.area_codes ac on ac.id = jo.area_code_id
      where jo.id = any(v_created_ids)
        and jo.organization_id = v_org_id
      group by op_id, coalesce(ac.code, 'General')
    ),
    per_op as (
      select
        op_id,
        sum(cnt)::int as total_cnt,
        string_agg(area_label || ' (' || cnt || ')', ', ' order by area_label) as area_summary
      from assigned
      group by op_id
    )
    insert into public.notifications (organization_id, user_id, kind, title, body, href)
    select
      v_org_id,
      up.id,
      'job_order_assigned',
      'Bulk Job Orders Assigned: ' || po.total_cnt || ' ' ||
        case
          when p_activity_type = 'disconnection' then
            case when po.total_cnt = 1 then 'Disconnection' else 'Disconnections' end
          else
            case when po.total_cnt = 1 then 'Reconnection' else 'Reconnections' end
        end,
      po.area_summary || coalesce(' · Batch: ' || nullif(btrim(coalesce(p_batch_label, '')), ''), ''),
      '/activities'
    from per_op po
    join public.user_profiles up
      on up.organization_id = v_org_id
     and up.is_active = true
     and up.operator_id = po.op_id
     and up.id is distinct from v_uid;
  end if;

  return jsonb_build_object('created', v_created, 'failed', v_failed);
end $$;

revoke all on function public.create_bulk_job_orders(jsonb, text, text) from public, anon;
grant execute on function public.create_bulk_job_orders(jsonb, text, text) to authenticated;

create or replace function public.update_org_chart_meta(p_org_id uuid, p_meta jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is distinct from current_org() or not can_edit_org_chart() then
    raise exception 'Only admins and department heads can update the organization chart header';
  end if;
  update public.organizations
    set org_chart_meta = p_meta
    where id = p_org_id;
end $$;

revoke all on function public.update_org_chart_meta(uuid, jsonb) from public, anon;
grant execute on function public.update_org_chart_meta(uuid, jsonb) to authenticated;

create or replace function public.seed_nwrb_sources_from_locations(p_org_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_inserted integer := 0;
begin
  if p_org_id is null then
    return 0;
  end if;

  if auth.uid() is not null then
    if p_org_id is distinct from current_org() or not can_manage_nwrb_sources() then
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

create or replace function public.transfer_genset(
  p_genset_id uuid,
  p_to_location text default null,
  p_new_status text default null,
  p_effective_at timestamptz default now(),
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_cur gensets%rowtype;
  v_updated gensets%rowtype;
  v_next_status text;
  v_next_location text;
  v_next_location_id uuid := null;
  v_effective_at timestamptz;
  v_open genset_assignments%rowtype;
  v_has_prior boolean := false;
  v_tr_id uuid := null;
begin
  if auth.uid() is null or not can_manage_gensets() then
    raise exception 'Only admins, schedulers, or granted department heads can transfer gensets.'
      using errcode = '42501';
  end if;

  v_org := current_org();

  select *
    into v_cur
    from gensets
   where id = p_genset_id
     and organization_id = v_org
   for update;

  if not found then
    raise exception 'Genset not found in current organization.'
      using errcode = '22023';
  end if;

  v_next_status := coalesce(nullif(btrim(coalesce(p_new_status, '')), ''), v_cur.status);
  if v_next_status not in ('active', 'standby_yard', 'under_repair', 'retired') then
    raise exception 'Invalid genset status "%".', v_next_status
      using errcode = '22023';
  end if;

  if v_next_status = 'active' then
    v_next_location := nullif(btrim(coalesce(p_to_location, '')), '');
    if v_next_location is null then
      v_next_location := nullif(btrim(coalesce(v_cur.current_location, '')), '');
    end if;
    if v_next_location is null then
      raise exception 'Active gensets must be assigned to a host site.'
        using errcode = '22023';
    end if;
    select id, name
      into v_next_location_id, v_next_location
      from pm_locations
     where organization_id = v_org
       and lower(btrim(name)) = lower(v_next_location)
     limit 1;
    if not found then
      v_next_location_id := null;
      v_next_location := btrim(coalesce(p_to_location, v_cur.current_location));
    end if;
  else
    v_next_location := null;
    v_next_location_id := null;
  end if;

  v_effective_at := coalesce(p_effective_at, now());
  if v_effective_at > now() + interval '5 minutes' then
    raise exception 'Transfer effective timestamp cannot be in the future.'
      using errcode = '22023';
  end if;

  if v_next_status is not distinct from v_cur.status
     and coalesce(v_next_location, '') is not distinct from coalesce(v_cur.current_location, '') then
    return jsonb_build_object(
      'genset', to_jsonb(v_cur),
      'transfer_id', null,
      'changed', false
    );
  end if;

  select * into v_open from genset_assignments where genset_id = v_cur.id and effective_to is null limit 1;
  select (count(*) > 1) or exists (select 1 from genset_transfers where genset_id = v_cur.id)
    into v_has_prior
    from genset_assignments
   where genset_id = v_cur.id;

  if v_open.id is not null and v_effective_at <= v_open.effective_from then
    if not coalesce(v_has_prior, false) then
      update genset_assignments
         set effective_from = v_effective_at - interval '1 second'
       where id = v_open.id;
    else
      raise exception 'Transfer timestamp (%) must be after the current assignment start (%).',
        v_effective_at, v_open.effective_from
        using errcode = '22023';
    end if;
  end if;

  perform set_config('app.genset_transfer_rpc', 'on', true);

  update gensets
     set status = v_next_status,
         location_id = v_next_location_id,
         current_location = v_next_location,
         updated_at = now()
   where id = v_cur.id
     and organization_id = v_org
   returning * into v_updated;

  if v_open.id is not null then
    update genset_assignments
       set effective_to = v_effective_at
     where id = v_open.id;
  end if;

  insert into genset_assignments (
    organization_id, genset_id, location_id, location_name, status, effective_from, effective_to, reason, assigned_by
  )
  values (
    v_org,
    v_cur.id,
    case when v_updated.status = 'active' then v_updated.location_id else null end,
    case when v_updated.status = 'active' then v_updated.current_location else null end,
    v_updated.status,
    v_effective_at,
    null,
    nullif(btrim(coalesce(p_reason, '')), ''),
    auth.uid()
  );

  insert into genset_transfers (
    organization_id, genset_id, from_location, to_location, from_location_id, to_location_id,
    from_status, to_status, reason, moved_by, moved_at
  )
  values (
    v_org,
    v_cur.id,
    nullif(btrim(coalesce(v_cur.current_location, '')), ''),
    v_updated.current_location,
    v_cur.location_id,
    v_updated.location_id,
    v_cur.status,
    v_updated.status,
    nullif(btrim(coalesce(p_reason, '')), ''),
    auth.uid(),
    v_effective_at
  )
  returning id into v_tr_id;

  perform set_config('app.genset_transfer_rpc', 'off', true);

  return jsonb_build_object(
    'genset', to_jsonb(v_updated),
    'transfer_id', v_tr_id,
    'changed', true,
    'moved_at', v_effective_at
  );
end $$;

revoke all on function public.transfer_genset(uuid, text, text, timestamptz, text) from public, anon;
grant execute on function public.transfer_genset(uuid, text, text, timestamptz, text) to authenticated;

create or replace function public.swap_gensets(
  p_genset_a_id uuid,
  p_genset_b_id uuid,
  p_effective_at timestamptz default now(),
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_first_id uuid;
  v_second_id uuid;
  v_a gensets%rowtype;
  v_b gensets%rowtype;
  v_ua gensets%rowtype;
  v_ub gensets%rowtype;
  v_open_a genset_assignments%rowtype;
  v_open_b genset_assignments%rowtype;
  v_prior_a boolean := false;
  v_prior_b boolean := false;
  v_effective_at timestamptz;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Direct unit swap');
begin
  if auth.uid() is null or not can_manage_gensets() then
    raise exception 'Only admins, schedulers, or granted department heads can swap gensets.'
      using errcode = '42501';
  end if;

  if p_genset_a_id is null or p_genset_b_id is null or p_genset_a_id = p_genset_b_id then
    raise exception 'Select two distinct gensets to swap.'
      using errcode = '22023';
  end if;

  v_effective_at := coalesce(p_effective_at, now());
  if v_effective_at > now() + interval '5 minutes' then
    raise exception 'Swap effective timestamp cannot be in the future.'
      using errcode = '22023';
  end if;

  v_org := current_org();
  v_first_id := least(p_genset_a_id, p_genset_b_id);
  v_second_id := greatest(p_genset_a_id, p_genset_b_id);

  perform id from gensets where id = v_first_id and organization_id = v_org for update;
  perform id from gensets where id = v_second_id and organization_id = v_org for update;

  select * into v_a from gensets where id = p_genset_a_id and organization_id = v_org;
  if not found then
    raise exception 'First genset not found in current organization.' using errcode = '22023';
  end if;

  select * into v_b from gensets where id = p_genset_b_id and organization_id = v_org;
  if not found then
    raise exception 'Second genset not found in current organization.' using errcode = '22023';
  end if;

  if v_a.status <> 'active' or v_b.status <> 'active'
     or nullif(btrim(coalesce(v_a.current_location, '')), '') is null
     or nullif(btrim(coalesce(v_b.current_location, '')), '') is null then
    raise exception 'Both gensets must be Active on site to perform a direct swap.'
      using errcode = '22023';
  end if;

  if lower(btrim(v_a.current_location)) = lower(btrim(v_b.current_location)) then
    raise exception 'Both gensets are already assigned to "%".', v_a.current_location
      using errcode = '22023';
  end if;

  select * into v_open_a from genset_assignments where genset_id = v_a.id and effective_to is null limit 1;
  select (count(*) > 1) or exists (select 1 from genset_transfers where genset_id = v_a.id)
    into v_prior_a from genset_assignments where genset_id = v_a.id;
  if v_open_a.id is not null and v_effective_at <= v_open_a.effective_from then
    if not coalesce(v_prior_a, false) then
      update genset_assignments set effective_from = v_effective_at - interval '1 second' where id = v_open_a.id;
    else
      raise exception 'Swap timestamp (%) must be after current assignment start (%) for %.',
        v_effective_at, v_open_a.effective_from, v_a.control_no using errcode = '22023';
    end if;
  end if;

  select * into v_open_b from genset_assignments where genset_id = v_b.id and effective_to is null limit 1;
  select (count(*) > 1) or exists (select 1 from genset_transfers where genset_id = v_b.id)
    into v_prior_b from genset_assignments where genset_id = v_b.id;
  if v_open_b.id is not null and v_effective_at <= v_open_b.effective_from then
    if not coalesce(v_prior_b, false) then
      update genset_assignments set effective_from = v_effective_at - interval '1 second' where id = v_open_b.id;
    else
      raise exception 'Swap timestamp (%) must be after current assignment start (%) for %.',
        v_effective_at, v_open_b.effective_from, v_b.control_no using errcode = '22023';
    end if;
  end if;

  perform set_config('app.swapping_gensets', 'on', true);
  perform set_config('app.genset_transfer_rpc', 'on', true);

  update gensets
     set location_id = v_b.location_id,
         current_location = v_b.current_location,
         updated_at = now()
   where id = v_a.id
   returning * into v_ua;

  update gensets
     set location_id = v_a.location_id,
         current_location = v_a.current_location,
         updated_at = now()
   where id = v_b.id
   returning * into v_ub;

  if v_open_a.id is not null then
    update genset_assignments set effective_to = v_effective_at where id = v_open_a.id;
  end if;
  if v_open_b.id is not null then
    update genset_assignments set effective_to = v_effective_at where id = v_open_b.id;
  end if;

  insert into genset_assignments (
    organization_id, genset_id, location_id, location_name, status, effective_from, effective_to, reason, assigned_by
  ) values
    (v_org, v_a.id, v_ua.location_id, v_ua.current_location, 'active', v_effective_at, null, v_reason, auth.uid()),
    (v_org, v_b.id, v_ub.location_id, v_ub.current_location, 'active', v_effective_at, null, v_reason, auth.uid());

  insert into genset_transfers (
    organization_id, genset_id, from_location, to_location, from_location_id, to_location_id,
    from_status, to_status, reason, moved_by, moved_at
  ) values
    (v_org, v_a.id, v_a.current_location, v_ua.current_location, v_a.location_id, v_ua.location_id, 'active', 'active', v_reason, auth.uid(), v_effective_at),
    (v_org, v_b.id, v_b.current_location, v_ub.current_location, v_b.location_id, v_ub.location_id, 'active', 'active', v_reason, auth.uid(), v_effective_at);

  perform set_config('app.genset_transfer_rpc', 'off', true);
  perform set_config('app.swapping_gensets', 'off', true);

  return jsonb_build_object(
    'genset_a', to_jsonb(v_ua),
    'genset_b', to_jsonb(v_ub),
    'moved_at', v_effective_at
  );
end $$;

revoke all on function public.swap_gensets(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.swap_gensets(uuid, uuid, timestamptz, text) to authenticated;

create or replace function public.send_accomplishment_nudge(
  p_target_user_id uuid,
  p_report_date date,
  p_shift_type_id uuid default null,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_org_id uuid;
  v_caller_id uuid;
  v_caller_name text;
  v_target_op_id uuid;
  v_target_active boolean := false;
  v_has_submitted boolean := false;
  v_recent_nudge timestamptz;
  v_href text;
  v_body text;
  v_dedupe text;
begin
  v_caller_id := auth.uid();
  v_org_id := current_org();
  if v_caller_id is null or v_org_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not can_send_accomplishment_nudge() then
    raise exception 'Only supervisors or admins can send accomplishment reminders' using errcode = '42501';
  end if;

  select coalesce(nullif(trim(up.full_name), ''), 'Supervisor')
  into v_caller_name
  from public.user_profiles up
  where up.id = v_caller_id and up.organization_id = v_org_id and up.is_active = true;

  v_caller_name := coalesce(v_caller_name, 'Supervisor');

  select up.operator_id, up.is_active
  into v_target_op_id, v_target_active
  from public.user_profiles up
  where up.id = p_target_user_id and up.organization_id = v_org_id;

  if not found or not v_target_active then
    raise exception 'Target employee account not found or inactive' using errcode = '22023';
  end if;

  select exists (
    select 1
    from public.accomplishment_reports ar
    where ar.organization_id = v_org_id
      and ar.report_date = p_report_date
      and coalesce(ar.is_sample, false) = false
      and ar.status in ('submitted', 'checked')
      and (
        ar.submitted_by = p_target_user_id
        or (v_target_op_id is not null and ar.operator_id = v_target_op_id)
      )
  ) into v_has_submitted;

  if v_has_submitted then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end if;

  select max(n.created_at)
  into v_recent_nudge
  from public.notifications n
  where n.organization_id = v_org_id
    and n.user_id = p_target_user_id
    and n.kind = 'report_reminder_nudge'
    and n.dedupe_key like ('acc_nudge:' || p_report_date::text || ':%')
    and n.created_at >= now() - interval '4 hours';

  if v_recent_nudge is not null then
    return jsonb_build_object('ok', false, 'reason', 'cooldown', 'last_nudged_at', v_recent_nudge);
  end if;

  v_href := '/reports?tab=my&date=' || p_report_date::text
    || case when p_shift_type_id is not null then '&shift=' || p_shift_type_id::text else '' end;
  v_body := coalesce(
    nullif(trim(coalesce(p_note, '')), ''),
    v_caller_name || ' reminded you to submit your Accomplishment Report for ' || p_report_date::text || '.'
  );
  v_dedupe := 'acc_nudge:' || p_report_date::text || ':' || floor(extract(epoch from now()))::bigint::text;

  insert into public.notifications (organization_id, user_id, kind, title, body, href, dedupe_key)
  values (
    v_org_id,
    p_target_user_id,
    'report_reminder_nudge',
    'Accomplishment Report Reminder',
    v_body,
    v_href,
    v_dedupe
  );

  return jsonb_build_object('ok', true, 'sent_at', now());
end $$;

revoke all on function public.send_accomplishment_nudge(uuid, date, uuid, text) from public, anon;
grant execute on function public.send_accomplishment_nudge(uuid, date, uuid, text) to authenticated;

-- ============================================================================
-- 3. Refactor trigger capability check & fix production trigger regressions
-- ============================================================================

create or replace function public.touch_daily_activities_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_manila_today date;
  v_caller_sig text;
begin
  if auth.uid() is not null and not can_verify_activity() then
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
  -- (exception: an admin may verify a real proxy log created on behalf of another assigned lead operator)
  if new.status = 'verified' then
    if tg_op = 'INSERT' or old.status is distinct from 'verified' then
      if auth.uid() is not null then
        if new.logged_by = auth.uid() or (tg_op = 'UPDATE' and old.logged_by = auth.uid()) then
          if not (
            current_role_name() = 'admin'
            and not coalesce(new.is_sample, false)
            and new.lead_operator_id is not null
            and (tg_op = 'INSERT' or old.lead_operator_id is not null)
            and new.lead_operator_id is distinct from current_operator_id()
            and (tg_op = 'INSERT' or old.lead_operator_id is distinct from current_operator_id())
          ) then
            raise exception 'You cannot verify your own activity log' using errcode = '42501';
          end if;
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

-- Fix 091 regression: never reference table-specific columns (like `pm_task_id` or `status`)
-- directly on `new`/`old` across multi-table trigger invocations; read them from `v_old`/`v_new` JSONB.
create or replace function public.guard_dept_head_real_log_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_old jsonb;
  v_new jsonb;
  v_key text;
  v_allowed text[];
  v_bad text[] := '{}';
  v_is_self_undo boolean := false;
  v_old_status text;
  v_new_status text;
  v_old_pm_task_id uuid;
  v_new_pm_task_id uuid;
  v_old_org_id uuid;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;

  v_role := current_role_name();
  if v_role not in ('manager', 'scheduler') then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
  end if;

  if tg_op = 'UPDATE' and tg_table_name = 'daily_activities' then
    v_is_self_undo :=
      (v_old ->> 'status') = 'verified'
      and (v_new ->> 'status') = 'submitted'
      and nullif(v_old ->> 'verified_by', '')::uuid = auth.uid()
      and nullif(v_old ->> 'verified_at', '') is not null
      and (v_old ->> 'verified_at')::timestamptz >= now() - interval '10 minutes'
      and coalesce(
        nullif(v_old ->> 'updated_at', '')::timestamptz,
        (v_old ->> 'verified_at')::timestamptz
      ) >= now() - interval '10 minutes'
      and nullif(v_new ->> 'verified_by', '') is null
      and nullif(v_new ->> 'verified_at', '') is null
      and (
        nullif(v_new ->> 'verified_signature_data', '') is null
        or (v_new ->> 'verified_signature_data') is not distinct from (v_old ->> 'verified_signature_data')
      );
  end if;

  if v_role = 'scheduler' then
    if tg_op = 'INSERT' then
      raise exception 'Schedulers cannot create % records', tg_table_name using errcode = '42501';
    end if;
    if tg_op = 'DELETE' then
      raise exception 'Schedulers cannot delete % records', tg_table_name using errcode = '42501';
    end if;
    if tg_table_name = 'job_orders' and not coalesce((v_old ->> 'is_sample')::boolean, false) then
      v_allowed := array[
        'status', 'completed_at', 'tat_justification', 'verified_signature_data'
      ];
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
      v_old_status := v_old ->> 'status';
      v_new_status := v_new ->> 'status';
      if v_new_status is distinct from v_old_status and v_new_status not in ('completed', 'in_progress') then
        raise exception 'Schedulers may only verify or return real job orders' using errcode = '42501';
      end if;
      return new;
    end if;

    if tg_table_name is distinct from 'daily_activities' or coalesce((v_old ->> 'is_sample')::boolean, false) then
      raise exception 'Schedulers can only verify, flag, or hold photos on real activity logs; % rows are read-only',
        tg_table_name using errcode = '42501';
    end if;

    v_allowed := array[
      'status', 'verified_by', 'verified_at', 'verified_signature_data',
      'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at',
      'pm_task_id'
    ];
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

    v_old_status := v_old ->> 'status';
    v_new_status := v_new ->> 'status';
    if v_new_status is distinct from v_old_status and v_new_status not in ('verified', 'flagged') and not v_is_self_undo then
      raise exception 'Schedulers may only verify or flag real activity logs' using errcode = '42501';
    end if;

    v_old_pm_task_id := nullif(v_old ->> 'pm_task_id', '')::uuid;
    v_new_pm_task_id := nullif(v_new ->> 'pm_task_id', '')::uuid;
    v_old_org_id := nullif(v_old ->> 'organization_id', '')::uuid;
    if v_new_pm_task_id is distinct from v_old_pm_task_id and v_new_pm_task_id is not null then
      if not exists (
        select 1 from public.pm_tasks
        where id = v_new_pm_task_id and organization_id = v_old_org_id
      ) then
        raise exception 'Cannot link activity log to a PM task outside your organization'
          using errcode = '42501';
      end if;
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
      'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at',
      'pm_task_id'
    ]
    when 'accomplishment_reports' then array[
      'status', 'checked_by', 'checked_at', 'checked_by_name',
      'checked_by_title', 'checked_signature_data', 'head_remarks'
    ]
    else array[]::text[]
  end;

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

  if tg_table_name = 'daily_activities' then
    v_old_status := v_old ->> 'status';
    v_new_status := v_new ->> 'status';
    if v_new_status is distinct from v_old_status
       and v_new_status not in ('verified', 'flagged')
       and not v_is_self_undo then
      raise exception 'Department heads may only verify or flag real activity logs' using errcode = '42501';
    end if;

    v_old_pm_task_id := nullif(v_old ->> 'pm_task_id', '')::uuid;
    v_new_pm_task_id := nullif(v_new ->> 'pm_task_id', '')::uuid;
    v_old_org_id := nullif(v_old ->> 'organization_id', '')::uuid;
    if v_new_pm_task_id is distinct from v_old_pm_task_id and v_new_pm_task_id is not null then
      if not exists (
        select 1 from public.pm_tasks
        where id = v_new_pm_task_id and organization_id = v_old_org_id
      ) then
        raise exception 'Cannot link activity log to a PM task outside your organization'
          using errcode = '42501';
      end if;
    end if;
  elsif tg_table_name = 'accomplishment_reports' then
    v_old_status := v_old ->> 'status';
    v_new_status := v_new ->> 'status';
    if v_new_status is distinct from v_old_status
       and v_new_status not in ('checked', 'returned') then
      raise exception 'Department heads may only check or return real accomplishment reports' using errcode = '42501';
    end if;
  end if;

  return new;
end $$;

-- Fix 078 regression: never emit real notifications when a sample accomplishment report is submitted/checked/returned.
create or replace function public.notify_on_accomplishment_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_inbox_href text;
  v_my_href text;
begin
  if coalesce(new.is_sample, false) then
    return new;
  end if;

  v_inbox_href := '/reports?tab=inbox&report=' || new.id::text;
  v_my_href := '/reports?tab=my&date=' || new.report_date::text
    || case when new.shift_type_id is not null then '&shift=' || new.shift_type_id::text else '' end;

  if (tg_op = 'INSERT' and new.status = 'submitted')
     or (tg_op = 'UPDATE' and new.status = 'submitted' and old.status is distinct from 'submitted') then
    if new.assigned_head_id is not null and new.assigned_head_id is distinct from new.submitted_by then
      insert into public.notifications (organization_id, user_id, kind, title, body, href)
      values (
        new.organization_id,
        new.assigned_head_id,
        'report_submitted',
        'New Accomplishment Report',
        coalesce(nullif(new.prepared_by_name, ''), 'Staff') || ' submitted BPEMS-F-002 for ' || new.report_date::text,
        v_inbox_href
      );
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'checked' and old.status is distinct from 'checked' then
    if new.submitted_by is not null and new.submitted_by is distinct from new.checked_by then
      insert into public.notifications (organization_id, user_id, kind, title, body, href)
      values (
        new.organization_id,
        new.submitted_by,
        'report_checked',
        'Accomplishment Report Checked',
        coalesce(nullif(new.checked_by_name, ''), 'Department Head') || ' checked your report for ' || new.report_date::text,
        v_my_href
      );
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'returned' and old.status is distinct from 'returned' then
    if new.submitted_by is not null then
      insert into public.notifications (organization_id, user_id, kind, title, body, href)
      values (
        new.organization_id,
        new.submitted_by,
        'report_returned',
        'Report Returned for Revision',
        coalesce(nullif(new.head_remarks, ''), 'Please review and update your report for ' || new.report_date::text),
        v_my_href
      );
    end if;
  end if;

  -- Auto-mark unread post-shift reminders as read once a non-sample report is submitted or checked.
  if coalesce(new.is_sample, false) = false and new.status in ('submitted', 'checked') then
    update public.notifications n
    set is_read = true
    where n.organization_id = new.organization_id
      and n.is_read = false
      and n.kind in ('report_reminder', 'report_reminder_nudge')
      and (
        n.user_id = new.submitted_by
        or (
          new.operator_id is not null
          and n.user_id in (
            select up.id
            from public.user_profiles up
            where up.organization_id = new.organization_id
              and up.operator_id = new.operator_id
          )
        )
      )
      and (
        n.dedupe_key like ('acc_reminder:' || new.report_date::text || ':%')
        or n.dedupe_key like ('acc_nudge:' || new.report_date::text || ':%')
        or n.href like ('%date=' || new.report_date::text || '%')
      );
  end if;

  return new;
end $$;

-- ============================================================================
-- 4. Update probe 88 and register migration 92 probes in setup_health_probes
-- ============================================================================

insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (88, 'create_bulk_job_orders() admin/manager only', 'all',
    '{"checks":[
      {"kind":"function_def_ilike","spec":{"function":"create_bulk_job_orders","pattern":"%can_dispatch_job_orders()%"}},
      {"kind":"function_def_ilike","spec":{"function":"can_dispatch_job_orders","pattern":"%''admin'', ''manager''%"}}
    ]}'::jsonb),
  (92, 'centralized role capability helpers', 'all',
    '{"checks":[
      {"kind":"function_exists","spec":{"function":"can_edit_schedule"}},
      {"kind":"function_exists","spec":{"function":"can_dispatch_job_orders"}},
      {"kind":"function_exists","spec":{"function":"can_verify_activity"}},
      {"kind":"function_exists","spec":{"function":"can_manage_gensets"}},
      {"kind":"function_exists","spec":{"function":"can_send_accomplishment_nudge"}},
      {"kind":"function_def_ilike","spec":{"function":"guard_dept_head_real_log_changes","pattern":"%v_new ->> ''pm_task_id''%"}},
      {"kind":"function_def_ilike","spec":{"function":"notify_on_accomplishment_report","pattern":"%if coalesce(new.is_sample, false) then%"}}
    ]}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
