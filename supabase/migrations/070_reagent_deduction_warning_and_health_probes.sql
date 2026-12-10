-- 070: Make skipped CHLORINE_REAGENT deductions visible, and probe migrations 067-070 in setup_health().
--
-- 069 requires >= 1 DPD sachet whenever a chlorine residual is logged and deducts that stock. The deduction was
-- skipped silently when the activity's site does not resolve to an inventory site, or when the CHLORINE_REAGENT
-- item does not exist for the organization: the form demanded sachets but no stock moved. The log must still be
-- saved (an operator in the field cannot fix inventory master data), so this raises a WARNING (visible in the
-- Postgres logs with the activity id) instead of an error. The function body is otherwise unchanged from 069.
--
-- setup_health() previously stopped at 066/069 and could not tell that 067 (job order read scope) or 068
-- (polymer grams) were missing; a missing 068 would deduct grams as kilograms. Probes are added for both.
-- Idempotent (create or replace).

create or replace function sync_consumable_chlorine_reagent(p_act daily_activities) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_site text;
  v_date date;
  v_sachets_raw text;
  v_sachets int;
  v_item_id uuid;
begin
  v_sachets_raw := nullif(btrim(coalesce(
    p_act.details->>'chlorineReagentSachets',
    p_act.details->'tankCleaning'->>'chlorineReagentSachets',
    ''
  )), '');

  if v_sachets_raw is null or v_sachets_raw !~ '^\d+$' then
    return;
  end if;

  v_sachets := v_sachets_raw::int;
  if v_sachets <= 0 then
    return;
  end if;

  v_date := coalesce(p_act.activity_date, current_date);
  v_site := resolve_inventory_site_name(p_act.organization_id, p_act.site_or_well);
  if v_site is null then
    raise warning 'CHLORINE_REAGENT deduction skipped for activity %: site "%" does not resolve to an inventory site',
      p_act.id, coalesce(p_act.site_or_well, '');
    return;
  end if;

  select id into v_item_id
    from consumable_items
    where organization_id = p_act.organization_id and code = 'CHLORINE_REAGENT'
    limit 1;

  if v_item_id is null then
    raise warning 'CHLORINE_REAGENT deduction skipped for activity %: item is not set up for the organization', p_act.id;
    return;
  end if;

  insert into consumable_movements (
    organization_id, item_id, site_name, movement_type, quantity_delta,
    movement_date, activity_id, notes, created_by
  ) values (
    p_act.organization_id, v_item_id, v_site, 'activity_usage', -v_sachets,
    v_date, p_act.id, 'Auto from Chlorine Residual Quality Check', p_act.logged_by
  );
end $$;

revoke all on function sync_consumable_chlorine_reagent(daily_activities) from public, anon, authenticated;
grant execute on function sync_consumable_chlorine_reagent(daily_activities) to service_role;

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
      pg_get_functiondef(to_regproc('public.sync_consumable_chlorine_reagent')) ilike '%deduction skipped%', false))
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
