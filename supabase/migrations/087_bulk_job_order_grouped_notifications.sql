-- 087: Bulk Job Order Import — Grouped Assignment Notifications & Transactional Batch RPC
--  1. Updates `public.notify_on_job_order_created()` so when
--     `current_setting('bpwi.suppress_jo_insert_notify', true) = 'on'` (set inside
--     `create_bulk_job_orders()`), per-row JO notifications are suppressed so assigned
--     fieldmen do not receive dozens of duplicate alerts from one bulk import.
--  2. Adds `public.create_bulk_job_orders(p_rows jsonb, p_activity_type text, p_batch_label text default null)`
--     (SECURITY DEFINER, `authenticated` only; `public`/`anon` revoked) to insert a billing
--     disconnection/reconnection batch row-by-row cleanly (continuing past single-row duplicates)
--     and emit ONE grouped summary notification per distinct active assigned fieldman
--     (e.g. "Bulk Job Orders Assigned: 24 Disconnections", body "BAR (18), PRR (6) · Batch: ...").
--  3. Registers `087` probes in `public.setup_health_probes`.

-- 1. Support suppressing per-row JO insert notifications during bulk batch imports -------------
create or replace function public.notify_on_job_order_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('bpwi.suppress_jo_insert_notify', true) = 'on' then
    return new;
  end if;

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

-- 2. Bulk Job Order intake RPC with 1 grouped summary notification per fieldman ----------------
create or replace function public.create_bulk_job_orders(
  p_rows jsonb,
  p_activity_type text,
  p_batch_label text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_role text;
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
  v_role := current_role_name();
  if v_uid is null or v_org_id is null or v_role not in ('admin', 'scheduler', 'manager') then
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

-- 3. Register migration 087 probes ---------------------------------------------------------------
insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (87, 'create_bulk_job_orders()', 'function_exists',
    '{"function":"create_bulk_job_orders"}'::jsonb),
  (87, 'bulk JO notification suppression guard', 'function_def_ilike',
    '{"function":"notify_on_job_order_created","pattern":"%suppress_jo_insert_notify%"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
