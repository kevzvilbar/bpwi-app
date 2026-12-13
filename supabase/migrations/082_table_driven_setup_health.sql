-- ============================================================
-- 082: Table-driven setup_health() probe registry
-- ============================================================
-- Replaces the hardcoded VALUES list inside public.setup_health() with a
-- declarative, table-driven registry (`public.setup_health_probes`).
--
-- Future migrations can register their own schema health probes with a single
-- idempotent INSERT ... ON CONFLICT DO UPDATE statement instead of copying the
-- full setup_health() function body.
--
-- Zero dynamic SQL (`EXECUTE`) is used: every probe kind is evaluated via a
-- closed, whitelisted CASE expression inside eval_setup_health_probe().

create table if not exists public.setup_health_probes (
  migration_num int not null check (migration_num >= 1),
  object_name text not null,
  probe_kind text not null check (probe_kind in (
    'always_true',
    'table_exists',
    'column_exists',
    'function_exists',
    'function_def_ilike',
    'trigger_exists',
    'constraint_exists',
    'policy_qual_ilike',
    'policy_with_check_ilike',
    'col_priv_revoked',
    'definer_anon_revoked',
    'all'
  )),
  spec jsonb not null default '{}'::jsonb,
  primary key (migration_num, object_name)
);

alter table public.setup_health_probes enable row level security;

revoke all on public.setup_health_probes from public, anon, authenticated;
grant select, insert, update, delete on public.setup_health_probes to service_role;

create or replace function public.eval_setup_health_probe(p_kind text, p_spec jsonb) returns boolean
language plpgsql stable set search_path = public as $$
declare
  v_schema text := coalesce(nullif(p_spec->>'schema', ''), 'public');
  v_table text := p_spec->>'table';
  v_col text := p_spec->>'column';
  v_fn text := p_spec->>'function';
  v_trigger text := p_spec->>'trigger';
  v_constraint text := p_spec->>'constraint';
  v_policy text := p_spec->>'policy';
  v_pattern text := p_spec->>'pattern';
  v_role text := p_spec->>'role';
  v_priv text := coalesce(nullif(p_spec->>'privilege', ''), 'SELECT');
  v_regclass regclass;
  v_sub jsonb;
  v_sub_kind text;
begin
  case p_kind
    when 'always_true' then
      return true;

    when 'table_exists' then
      return to_regclass(format('%I.%I', v_schema, v_table)) is not null;

    when 'column_exists' then
      return exists (
        select 1
        from information_schema.columns
        where table_schema = v_schema
          and table_name = v_table
          and column_name = v_col
      );

    when 'function_exists' then
      return to_regproc(format('%I.%I', v_schema, v_fn)) is not null;

    when 'function_def_ilike' then
      return coalesce(
        pg_get_functiondef(to_regproc(format('%I.%I', v_schema, v_fn))) ilike v_pattern,
        false
      );

    when 'trigger_exists' then
      return exists (
        select 1
        from pg_trigger
        where tgname = v_trigger
          and not tgisinternal
      );

    when 'constraint_exists' then
      v_regclass := to_regclass(format('%I.%I', v_schema, v_table));
      if v_regclass is null then
        return false;
      end if;
      return exists (
        select 1
        from pg_constraint
        where conname = v_constraint
          and conrelid = v_regclass
      );

    when 'policy_qual_ilike' then
      return exists (
        select 1
        from pg_policies
        where schemaname = v_schema
          and tablename = v_table
          and policyname = v_policy
          and qual ilike v_pattern
      );

    when 'policy_with_check_ilike' then
      if coalesce((p_spec->>'pass_if_table_missing')::boolean, false)
         and to_regclass(format('%I.%I', v_schema, v_table)) is null then
        return true;
      end if;
      return exists (
        select 1
        from pg_policies
        where schemaname = v_schema
          and tablename = v_table
          and policyname = v_policy
          and with_check ilike v_pattern
      );

    when 'col_priv_revoked' then
      if not exists (
        select 1
        from information_schema.columns
        where table_schema = v_schema
          and table_name = v_table
          and column_name = v_col
      ) then
        return false;
      end if;
      return not has_column_privilege(v_role, format('%I.%I', v_schema, v_table), v_col, v_priv);

    when 'definer_anon_revoked' then
      return not exists (
        select 1
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = v_schema
          and p.prosecdef
          and p.prorettype <> 'trigger'::regtype
          and has_function_privilege('anon', p.oid, 'execute')
      );

    when 'all' then
      if jsonb_typeof(p_spec->'checks') <> 'array' or jsonb_array_length(p_spec->'checks') = 0 then
        return false;
      end if;
      for v_sub in select value from jsonb_array_elements(p_spec->'checks') loop
        v_sub_kind := v_sub->>'kind';
        if v_sub_kind is null or v_sub_kind = 'all' then
          return false;
        end if;
        if not public.eval_setup_health_probe(v_sub_kind, coalesce(v_sub->'spec', '{}'::jsonb)) then
          return false;
        end if;
      end loop;
      return true;

    else
      return false;
  end case;
end $$;

revoke all on function public.eval_setup_health_probe(text, jsonb) from public, anon, authenticated;
grant execute on function public.eval_setup_health_probe(text, jsonb) to service_role;

-- Seed all existing migration probes (053 through 082) idempotently.
insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (53, 'pm_locations.parent_id', 'column_exists',
    '{"table":"pm_locations","column":"parent_id"}'::jsonb),
  (55, 'resolve_genset_host_root()', 'function_exists',
    '{"function":"resolve_genset_host_root"}'::jsonb),
  (56, 'pm_task_locations', 'table_exists',
    '{"table":"pm_task_locations"}'::jsonb),
  (56, 'genset_assignments', 'table_exists',
    '{"table":"genset_assignments"}'::jsonb),
  (56, 'swap_gensets()', 'function_exists',
    '{"function":"swap_gensets"}'::jsonb),
  (59, 'user_signatures', 'table_exists',
    '{"table":"user_signatures"}'::jsonb),
  (61, 'nwrb_sources', 'table_exists',
    '{"table":"nwrb_sources"}'::jsonb),
  (63, 'guard_nwrb_monthly_reading()', 'function_exists',
    '{"function":"guard_nwrb_monthly_reading"}'::jsonb),
  (64, 'nwrb_permittee_profiles', 'table_exists',
    '{"table":"nwrb_permittee_profiles"}'::jsonb),
  (65, 'sync_desludging_pm_tasks()', 'function_exists',
    '{"function":"sync_desludging_pm_tasks"}'::jsonb),
  (66, 'setup_health()', 'always_true',
    '{}'::jsonb),
  (67, 'job_orders read scope', 'policy_qual_ilike',
    '{"table":"job_orders","policy":"job_orders read","pattern":"%assigned_operator_ids%"}'::jsonb),
  (68, 'polymer grams conversion', 'function_def_ilike',
    '{"function":"sync_consumable_chemical_dosing","pattern":"%gram%"}'::jsonb),
  (69, 'enforce_chlorine_reagent_before_ppm()', 'function_exists',
    '{"function":"enforce_chlorine_reagent_before_ppm"}'::jsonb),
  (69, 'sync_consumable_chlorine_reagent()', 'function_exists',
    '{"function":"sync_consumable_chlorine_reagent"}'::jsonb),
  (70, 'reagent deduction warning', 'function_def_ilike',
    '{"function":"sync_consumable_chlorine_reagent","pattern":"%deduction skipped%"}'::jsonb),
  (71, 'job_orders completed_at guard', 'function_def_ilike',
    '{"function":"touch_job_orders_updated_at","pattern":"%cannot be earlier than creation time%"}'::jsonb),
  (71, 'daily_activities self-verify block', 'function_def_ilike',
    '{"function":"touch_daily_activities_updated_at","pattern":"%cannot verify your own activity log%"}'::jsonb),
  (71, 'list_staff_phone_numbers()', 'all',
    '{"checks":[
      {"kind":"function_exists","spec":{"function":"list_staff_phone_numbers"}},
      {"kind":"col_priv_revoked","spec":{"role":"authenticated","table":"operators","column":"phone_number","privilege":"SELECT"}}
    ]}'::jsonb),
  (71, 'daily_activities_gps_lat_range_chk', 'constraint_exists',
    '{"table":"daily_activities","constraint":"daily_activities_gps_lat_range_chk"}'::jsonb),
  (72, 'restructure_org_positions()', 'function_exists',
    '{"function":"restructure_org_positions"}'::jsonb),
  (72, 'assign_user_to_position()', 'function_exists',
    '{"function":"assign_user_to_position"}'::jsonb),
  (72, 'definer anon execute revoked', 'definer_anon_revoked',
    '{"schema":"public"}'::jsonb),
  (73, 'setup_health() caller check', 'always_true',
    '{}'::jsonb),
  (74, 'pavia_meter_remarks', 'column_exists',
    '{"table":"pavia_meter_remarks","column":"resolution_note"}'::jsonb),
  (74, 'resolve_pavia_meter_remark_on_repair()', 'function_exists',
    '{"function":"resolve_pavia_meter_remark_on_repair"}'::jsonb),
  (74, 'resolve_pavia_meter_remark_on_replacement()', 'function_exists',
    '{"function":"resolve_pavia_meter_remark_on_replacement"}'::jsonb),
  (75, 'pavia_meter_remarks.resolved_on and reopen triggers', 'all',
    '{"checks":[
      {"kind":"trigger_exists","spec":{"trigger":"trg_daily_activities_reopen_pavia_meter_remark"}},
      {"kind":"column_exists","spec":{"table":"pavia_meter_remarks","column":"resolved_on"}}
    ]}'::jsonb),
  (76, 'incident_reports', 'table_exists',
    '{"table":"incident_reports"}'::jsonb),
  (76, 'guard_incident_report_row()', 'function_exists',
    '{"function":"guard_incident_report_row"}'::jsonb),
  (76, 'notify_on_incident_report()', 'function_exists',
    '{"function":"notify_on_incident_report"}'::jsonb),
  (76, 'activity-media incident photo upload policy', 'policy_with_check_ilike',
    '{"schema":"storage","table":"objects","policy":"activity-media operator admin insert","pattern":"%incident-%","pass_if_table_missing":true}'::jsonb),
  (77, 'incident review assignment guard', 'trigger_exists',
    '{"trigger":"trg_incident_reports_review_guard"}'::jsonb),
  (78, 'notifications.dedupe_key', 'column_exists',
    '{"table":"notifications","column":"dedupe_key"}'::jsonb),
  (78, 'generate_accomplishment_reminders()', 'function_exists',
    '{"function":"generate_accomplishment_reminders"}'::jsonb),
  (78, 'sync_my_accomplishment_reminders()', 'function_exists',
    '{"function":"sync_my_accomplishment_reminders"}'::jsonb),
  (78, 'send_accomplishment_nudge()', 'function_exists',
    '{"function":"send_accomplishment_nudge"}'::jsonb),
  (79, 'shift-window accomplishment reminders', 'function_def_ilike',
    '{"function":"generate_accomplishment_reminders","pattern":"%source_activity_id%"}'::jsonb),
  (80, 'noted incident report re-edit', 'all',
    '{"checks":[
      {"kind":"function_def_ilike","spec":{"function":"guard_incident_report_row","pattern":"%sends it back to Pending Note%"}},
      {"kind":"policy_qual_ilike","spec":{"table":"incident_reports","policy":"incident_reports update","pattern":"%noted%"}}
    ]}'::jsonb),
  (81, 'flag noted incident report', 'function_def_ilike',
    '{"function":"guard_incident_report_row","pattern":"%flags a Noted report for revision%"}'::jsonb),
  (82, 'setup_health_probes', 'table_exists',
    '{"table":"setup_health_probes"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;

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

  select jsonb_agg(
    jsonb_build_object(
      'migration', p.migration_num,
      'object', p.object_name,
      'ok', public.eval_setup_health_probe(p.probe_kind, p.spec)
    )
    order by p.migration_num, p.object_name
  )
  into v_checks
  from public.setup_health_probes p;

  begin
    v_cron := to_regclass('cron.job') is not null;
  exception when others then
    v_cron := false;
  end;

  return jsonb_build_object('checks', coalesce(v_checks, '[]'::jsonb), 'pg_cron_available', v_cron);
end $$;

revoke all on function public.setup_health() from public, anon;
grant execute on function public.setup_health() to authenticated, service_role;
