-- 078: Post-shift Accomplishment Report reminders (90-min grace window), manual supervisor
--      nudge RPC, deep-linked report notifications, and auto-clearing on submission.
--
-- 1. Adds `notifications.dedupe_key` + partial unique index `(user_id, dedupe_key)` so automatic
--    post-shift reminders are strictly idempotent across concurrent cron and app-open syncs.
-- 2. Upgrades `notify_on_accomplishment_report()` so every accomplishment notification deep-links
--    directly to the target report (`/reports?tab=inbox&report=<id>` or `/reports?tab=my&date=<ymd>`)
--    and automatically marks unread reminders read as soon as the report is submitted or checked.
-- 3. Adds `generate_accomplishment_reminders()` (scoped strictly to non-sample `daily_activities`
--    where the active user is Lead Operator or Logger, firing 90 minutes after scheduled shift end
--    in Asia/Manila time including overnight shifts, or 90 min after midnight if unscheduled),
--    `sync_my_accomplishment_reminders()` for lazy authenticated self-sync, and
--    `send_accomplishment_nudge()` for supervisor follow-ups with 4-hour cooldown.
-- 4. Extends `setup_health()` with probes for migration 078.
-- Idempotent.

alter table public.notifications
  add column if not exists dedupe_key text;

create unique index if not exists notifications_user_dedupe_uidx
  on public.notifications (user_id, dedupe_key)
  where dedupe_key is not null;

create index if not exists notifications_org_kind_created_idx
  on public.notifications (organization_id, kind, created_at desc);

-- Upgrade accomplishment report trigger: deep-link hrefs + auto-clear unread reminders on submit/check.
create or replace function public.notify_on_accomplishment_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_inbox_href text;
  v_my_href text;
begin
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

drop trigger if exists trg_notify_accomplishment_report on public.accomplishment_reports;
create trigger trg_notify_accomplishment_report
  after insert or update of status on public.accomplishment_reports
  for each row execute function public.notify_on_accomplishment_report();

-- Core idempotent post-shift reminder generator (Lead or Logger on real logs, 90m after shift end).
create or replace function public.generate_accomplishment_reminders(
  p_target_user_id uuid default null,
  p_now timestamptz default now()
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_is_privileged boolean;
  v_now_mnl timestamp;
  v_today date;
  v_min_date date;
  v_rec record;
  v_shift_id uuid;
  v_shift_code text;
  v_shift_start time;
  v_shift_end time;
  v_shift_end_mnl timestamp;
  v_has_submitted boolean;
  v_has_draft boolean;
  v_dedupe_key text;
  v_href text;
  v_title text;
  v_body text;
  v_inserted integer := 0;
  v_row_count integer := 0;
begin
  v_is_privileged :=
    coalesce(auth.role(), '') = 'service_role'
    or (auth.role() is null and auth.uid() is null and session_user = 'postgres')
    or current_role_name() = 'admin';

  if p_target_user_id is null then
    if not v_is_privileged then
      raise exception 'Only admins or server cron can generate organization-wide accomplishment reminders'
        using errcode = '42501';
    end if;
  else
    if not v_is_privileged and p_target_user_id is distinct from auth.uid() then
      raise exception 'Users may only sync their own accomplishment reminders'
        using errcode = '42501';
    end if;
  end if;

  v_now_mnl := p_now at time zone 'Asia/Manila';
  v_today := v_now_mnl::date;
  v_min_date := v_today - 2;

  for v_rec in
    select
      da.organization_id,
      up.id as user_id,
      up.operator_id,
      da.activity_date,
      count(distinct da.id)::integer as log_count
    from public.daily_activities da
    join public.user_profiles up
      on up.organization_id = da.organization_id
     and up.is_active = true
     and (
       da.logged_by = up.id
       or (up.operator_id is not null and da.lead_operator_id = up.operator_id)
     )
    where coalesce(da.is_sample, false) = false
      and da.activity_date between v_min_date and v_today
      and (p_target_user_id is null or up.id = p_target_user_id)
    group by da.organization_id, up.id, up.operator_id, da.activity_date
  loop
    v_shift_id := null;
    v_shift_code := null;
    v_shift_start := null;
    v_shift_end := null;

    if v_rec.operator_id is not null then
      select st.id, st.code, st.start_time, st.end_time
      into v_shift_id, v_shift_code, v_shift_start, v_shift_end
      from public.schedule_assignments sa
      join public.shift_types st on st.id = sa.shift_type_id
      where sa.organization_id = v_rec.organization_id
        and sa.operator_id = v_rec.operator_id
        and sa.schedule_date = v_rec.activity_date
        and coalesce(st.is_off, false) = false
      limit 1;
    end if;

    if v_shift_start is not null and v_shift_end is not null then
      if v_shift_end > v_shift_start then
        v_shift_end_mnl := (v_rec.activity_date::timestamp + v_shift_end);
      else
        v_shift_end_mnl := ((v_rec.activity_date + 1)::timestamp + v_shift_end);
      end if;
    else
      -- Unscheduled / ad-hoc real log: default shift end to midnight of activity_date (+90m = 01:30 next day).
      v_shift_end_mnl := ((v_rec.activity_date + 1)::timestamp);
    end if;

    -- Respect the 90-minute post-shift wrap-up grace window.
    if v_now_mnl < (v_shift_end_mnl + interval '90 minutes') then
      continue;
    end if;

    select
      coalesce(bool_or(ar.status in ('submitted', 'checked', 'returned')), false),
      coalesce(bool_or(ar.status = 'draft'), false)
    into v_has_submitted, v_has_draft
    from public.accomplishment_reports ar
    where ar.organization_id = v_rec.organization_id
      and ar.report_date = v_rec.activity_date
      and coalesce(ar.is_sample, false) = false
      and (
        ar.submitted_by = v_rec.user_id
        or (v_rec.operator_id is not null and ar.operator_id = v_rec.operator_id)
      );

    if v_has_submitted then
      continue;
    end if;

    v_dedupe_key := 'acc_reminder:' || v_rec.activity_date::text || ':' || coalesce(v_shift_id::text, 'any');
    v_href := '/reports?tab=my&date=' || v_rec.activity_date::text
      || case when v_shift_id is not null then '&shift=' || v_shift_id::text else '' end;

    if v_has_draft then
      v_title := 'Accomplishment Draft Not Sent';
      v_body := 'Your Accomplishment Report draft for ' || v_rec.activity_date::text
        || case when v_shift_code is not null then ' (' || v_shift_code || ')' else '' end
        || ' has not been submitted yet (' || v_rec.log_count::text
        || case when v_rec.log_count = 1 then ' log).' else ' logs).' end;
    else
      v_title := 'Accomplishment Report Missing';
      v_body := 'You logged ' || v_rec.log_count::text
        || case when v_rec.log_count = 1 then ' activity on ' else ' activities on ' end
        || v_rec.activity_date::text
        || case when v_shift_code is not null then ' (' || v_shift_code || ')' else '' end
        || ' — please submit your BPEMS-F-002 report.';
    end if;

    insert into public.notifications (organization_id, user_id, kind, title, body, href, dedupe_key)
    values (
      v_rec.organization_id,
      v_rec.user_id,
      'report_reminder',
      v_title,
      v_body,
      v_href,
      v_dedupe_key
    )
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

    get diagnostics v_row_count = row_count;
    v_inserted := v_inserted + v_row_count;
  end loop;

  return v_inserted;
end $$;

revoke all on function public.generate_accomplishment_reminders(uuid, timestamptz) from public, anon;
grant execute on function public.generate_accomplishment_reminders(uuid, timestamptz) to authenticated, service_role;

-- Authenticated self-sync wrapper invoked lazily by NotificationBell.
create or replace function public.sync_my_accomplishment_reminders() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return 0;
  end if;
  return public.generate_accomplishment_reminders(auth.uid(), now());
end $$;

revoke all on function public.sync_my_accomplishment_reminders() from public, anon;
grant execute on function public.sync_my_accomplishment_reminders() to authenticated;

-- Supervisor manual nudge RPC (same-org, role-guarded, skip submitted/checked, 4h cooldown).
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
  v_caller_role text;
  v_caller_can_approve boolean := false;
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

  select up.role, coalesce(up.can_approve, false), coalesce(nullif(trim(up.full_name), ''), 'Supervisor')
  into v_caller_role, v_caller_can_approve, v_caller_name
  from public.user_profiles up
  where up.id = v_caller_id and up.organization_id = v_org_id and up.is_active = true;

  if coalesce(v_caller_role, '') not in ('admin', 'manager', 'scheduler') and not v_caller_can_approve then
    raise exception 'Only supervisors or admins can send accomplishment reminders' using errcode = '42501';
  end if;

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

-- Update setup_health() monotonically with 078 probes.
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
      select 1 from pg_trigger where tgname = 'trg_incident_reports_review_guard')),
    (78, 'notifications.dedupe_key', exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'notifications' and column_name = 'dedupe_key')),
    (78, 'generate_accomplishment_reminders()', to_regproc('public.generate_accomplishment_reminders') is not null),
    (78, 'sync_my_accomplishment_reminders()', to_regproc('public.sync_my_accomplishment_reminders') is not null),
    (78, 'send_accomplishment_nudge()', to_regproc('public.send_accomplishment_nudge') is not null)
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
