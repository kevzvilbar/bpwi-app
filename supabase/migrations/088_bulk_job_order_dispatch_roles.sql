-- 088: Bulk job-order import is limited to the roles that may create real job orders.
--
-- 087's create_bulk_job_orders() accepted `scheduler`, but the `job_orders insert` policy (083) only lets
-- `admin` and `manager` create real job orders. Because the function is SECURITY DEFINER it bypasses RLS, so a
-- scheduler could create (and assign) real job orders by calling the RPC directly. This redefines the function
-- with the same body and the role check aligned to the policy.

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
  -- Same roles the `job_orders insert` policy allows for real job orders (083): admin and department head.
  -- A SECURITY DEFINER function bypasses RLS, so the role has to be enforced here.
  if v_uid is null or v_org_id is null or v_role not in ('admin', 'manager') then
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

insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (88, 'create_bulk_job_orders() admin/manager only', 'function_def_ilike',
    '{"function":"create_bulk_job_orders","pattern":"%v_role not in (''admin'', ''manager'')%"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
