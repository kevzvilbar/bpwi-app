-- 077: Close two silent gaps left by 076 (incident reports).
--
-- 1. Reviewer edits of routing fields. 076 locks the report contents while a report is `submitted`, but a
--    reviewing head/admin could still change who it is assigned to or which operators it involves, which
--    redirects the report without the reporter knowing. A second BEFORE UPDATE trigger (it fires after
--    trg_incident_reports_guard, alphabetically) rejects those changes for `submitted` reports. Setting
--    assigned_superior_id to NULL stays allowed because deleting a user fires an ON DELETE SET NULL update,
--    and reporter_operator_id is not guarded for the same reason (deleting an operator must keep working).
--
-- 2. 076 creates the activity-media storage policies inside a block that ends with `exception when others then
--    null`, so any failure there silently rolls the whole block back: incident photo upload would then fail
--    with no migration error. setup_health() now probes the incident-capable insert policy so the admin
--    setup panel shows it. (Applied migrations cannot be edited, so this migration only adds the probe.)
-- Idempotent.

create or replace function public.guard_incident_report_review_routing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'submitted' and auth.uid() is not null then
    if (new.assigned_superior_id is distinct from old.assigned_superior_id and new.assigned_superior_id is not null)
       or new.involved_operator_ids is distinct from old.involved_operator_ids then
      raise exception 'Routing of a submitted incident report cannot be changed during review; return the report for revision instead'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_incident_reports_review_guard on public.incident_reports;
create trigger trg_incident_reports_review_guard
  before update on public.incident_reports
  for each row execute function public.guard_incident_report_review_routing();

create or replace function public.setup_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_checks jsonb;
  v_cron boolean := false;
begin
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
      where table_schema = 'public' and table_name = 'pavia_meter_remarks' and column_name = 'resolved_on')),
    (76, 'incident_reports', to_regclass('public.incident_reports') is not null),
    (76, 'guard_incident_report_row()', to_regproc('public.guard_incident_report_row') is not null),
    (76, 'notify_on_incident_report()', to_regproc('public.notify_on_incident_report') is not null),
    (76, 'activity-media incident photo upload policy', to_regclass('storage.objects') is null or exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname = 'activity-media operator admin insert'
        and with_check ilike '%incident-%')),
    (77, 'incident review assignment guard', exists (
      select 1 from pg_trigger where tgname = 'trg_incident_reports_review_guard'))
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
