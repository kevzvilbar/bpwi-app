-- Migration 072: Atomic Org-Chart Restructuring RPCs & SECURITY DEFINER Execute Hardening
--
-- 1. Replaces multi-step client-side org-chart mutations with transactional SECURITY DEFINER RPCs:
--    - public.restructure_org_positions(p_source_id uuid, p_target_id uuid, p_archive_source boolean)
--    - public.assign_user_to_position(p_user_id uuid, p_position_id uuid)
-- 2. Explicitly revokes EXECUTE from PUBLIC and anon on every callable non-trigger SECURITY DEFINER
--    function that relied on default Postgres grants, granting EXECUTE only to authenticated/service_role.
-- 3. Extends setup_health() with migration 072 probes and permits scheduled service_role health probes.

-- 1. Atomic Org-Chart Restructure / Absorb Department RPC -----------------------------------------
create or replace function public.restructure_org_positions(
  p_source_id uuid,
  p_target_id uuid,
  p_archive_source boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := current_org();
  v_role app_role := current_role_name();
  v_source public.org_positions%rowtype;
  v_target public.org_positions%rowtype;
  v_has_cycle boolean := false;
  v_moved_op_ids uuid[] := '{}'::uuid[];
  v_moved_count integer := 0;
  v_secondary_count integer := 0;
  v_archive boolean := coalesce(p_archive_source, true);
begin
  if v_org is null or v_role is distinct from 'admin' then
    raise exception 'Only admins can restructure org chart positions' using errcode = '42501';
  end if;

  if p_source_id is null or p_target_id is null or p_source_id = p_target_id then
    raise exception 'Select two different positions to restructure' using errcode = '22023';
  end if;

  -- Lock source and target rows in deterministic UUID order to prevent deadlocks
  if p_source_id < p_target_id then
    select * into v_source from public.org_positions where id = p_source_id and organization_id = v_org for update;
    select * into v_target from public.org_positions where id = p_target_id and organization_id = v_org for update;
  else
    select * into v_target from public.org_positions where id = p_target_id and organization_id = v_org for update;
    select * into v_source from public.org_positions where id = p_source_id and organization_id = v_org for update;
  end if;

  if v_source.id is null then
    raise exception 'Source position not found in organization' using errcode = 'P0002';
  end if;

  if v_target.id is null then
    raise exception 'Target position not found in organization' using errcode = 'P0002';
  end if;

  -- Guard against circular reporting lines (target inside source's subtree)
  with recursive descendants as (
    select id, parent_position_id
      from public.org_positions
     where organization_id = v_org
       and parent_position_id = p_source_id
    union all
    select child.id, child.parent_position_id
      from public.org_positions child
      join descendants d on child.parent_position_id = d.id
     where child.organization_id = v_org
  )
  select exists(select 1 from descendants where id = p_target_id) into v_has_cycle;

  if v_has_cycle then
    raise exception 'Invalid restructure: target position reports under the source position' using errcode = '22023';
  end if;

  -- Re-parent direct children atomically and collect any linked operator IDs
  with moved as (
    update public.org_positions
       set parent_position_id = p_target_id
     where organization_id = v_org
       and parent_position_id = p_source_id
    returning id, holder_operator_id
  )
  select count(*)::int,
         coalesce(array_agg(holder_operator_id) filter (where holder_operator_id is not null), '{}'::uuid[])
    into v_moved_count, v_moved_op_ids
    from moved;

  -- Sync operators.department_head_id when the target head has a linked user account
  if v_target.holder_user_id is not null and coalesce(array_length(v_moved_op_ids, 1), 0) > 0 then
    update public.operators
       set department_head_id = v_target.holder_user_id
     where organization_id = v_org
       and id = any(v_moved_op_ids);
  end if;

  -- Re-parent secondary dotted-line children (avoiding self-reference)
  with sec_moved as (
    update public.org_positions
       set secondary_parent_id = case when id = p_target_id then null else p_target_id end
     where organization_id = v_org
       and secondary_parent_id = p_source_id
    returning id
  )
  select count(*)::int into v_secondary_count from sec_moved;

  if v_archive then
    update public.org_positions
       set is_active = false,
           is_vacant = true,
           holder_user_id = null,
           holder_operator_id = null
     where id = p_source_id
       and organization_id = v_org;
  end if;

  return jsonb_build_object(
    'moved_count', v_moved_count,
    'secondary_moved_count', v_secondary_count,
    'archived_source', v_archive
  );
end $$;

revoke all on function public.restructure_org_positions(uuid, uuid, boolean) from public, anon;
grant execute on function public.restructure_org_positions(uuid, uuid, boolean) to authenticated;

-- 2. Atomic User-to-Org-Position Assignment RPC ---------------------------------------------------
create or replace function public.assign_user_to_position(
  p_user_id uuid,
  p_position_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := current_org();
  v_role app_role := current_role_name();
  v_user_exists boolean := false;
  v_pos_exists boolean := false;
begin
  if v_org is null or v_role is distinct from 'admin' then
    raise exception 'Only admins can assign users to org positions' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'User ID is required' using errcode = '22023';
  end if;

  select exists(
    select 1
      from public.user_profiles
     where id = p_user_id
       and organization_id = v_org
  ) into v_user_exists;

  if not v_user_exists then
    raise exception 'User not found in organization' using errcode = 'P0002';
  end if;

  if p_position_id is not null then
    select exists(
      select 1
        from public.org_positions
       where id = p_position_id
         and organization_id = v_org
       for update
    ) into v_pos_exists;

    if not v_pos_exists then
      raise exception 'Position not found in organization' using errcode = 'P0002';
    end if;
  end if;

  -- Vacate any previous position(s) held by this user in the same transaction
  update public.org_positions
     set holder_user_id = null,
         is_vacant = true
   where organization_id = v_org
     and holder_user_id = p_user_id
     and id is distinct from p_position_id;

  if p_position_id is not null then
    update public.org_positions
       set holder_user_id = p_user_id,
           is_vacant = false
     where id = p_position_id
       and organization_id = v_org;
  end if;

  return jsonb_build_object(
    'user_id', p_user_id,
    'position_id', p_position_id
  );
end $$;

revoke all on function public.assign_user_to_position(uuid, uuid) from public, anon;
grant execute on function public.assign_user_to_position(uuid, uuid) to authenticated;

-- 3. Explicit REVOKE EXECUTE from PUBLIC and anon on all callable SECURITY DEFINER functions ------
revoke all on function public.current_org() from public, anon;
grant execute on function public.current_org() to authenticated, service_role;

revoke all on function public.current_role_name() from public, anon;
grant execute on function public.current_role_name() to authenticated, service_role;

revoke all on function public.current_operator_id() from public, anon;
grant execute on function public.current_operator_id() to authenticated, service_role;

revoke all on function public.has_edit_grant(date) from public, anon;
grant execute on function public.has_edit_grant(date) to authenticated, service_role;

revoke all on function public.is_approver() from public, anon;
grant execute on function public.is_approver() to authenticated, service_role;

revoke all on function public.submit_change_request(uuid, text) from public, anon;
grant execute on function public.submit_change_request(uuid, text) to authenticated, service_role;

-- 4. Extend setup_health() with migration 072 probes and allow service_role cron checks -----------
create or replace function public.setup_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_checks jsonb;
  v_cron boolean := false;
begin
  if not (auth.uid() is null and current_user in ('service_role', 'postgres'))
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
        and has_function_privilege('anon', p.oid, 'execute')))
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
