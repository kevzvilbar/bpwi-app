-- 079: Shift-window activity attribution for post-shift Accomplishment Report reminders.
--
-- Fixes false-positive reminders on Rest Days / Leave / Holidays when an operator logs activities
-- past midnight during an overnight or extended evening shift, or clocks in up to 1 hour early
-- before a midnight-start shift:
-- 1. Skips any activity already referenced via `entries[].source_activity_id` in a non-sample
--    submitted/checked/returned accomplishment report for that operator/user.
-- 2. Attributes each remaining real Lead/Logger activity to its operating shift date by matching
--    `coalesce(started_at, completed_at, created_at)` (in Asia/Manila time) against working
--    `schedule_assignments` on `activity_date - 1`, `activity_date`, and `activity_date + 1`
--    (excluding both `shift_types.is_off = true` and `area_codes.category in ('rest','leave','holiday')`)
--    using a 60-minute early-in and 90-minute late-out window, plus Rest Day spillover up to
--    180 min after yesterday's shift end (240 min if tagged with that shift) or 120 min before
--    tomorrow's shift start (180 min if tagged with that shift).
-- 3. Extends `setup_health()` monotonically with a migration 079 probe.
-- Idempotent.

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
    with raw_acts as (
      select distinct on (da.organization_id, up.id, da.id)
        da.organization_id,
        up.id as user_id,
        up.operator_id,
        da.id as activity_id,
        da.activity_date,
        da.shift_type_id as act_shift_id,
        case
          when da.started_at is not null then (da.started_at at time zone 'Asia/Manila')
          when da.completed_at is not null then (da.completed_at at time zone 'Asia/Manila')
          when (da.created_at at time zone 'Asia/Manila')::date = da.activity_date
            then (da.created_at at time zone 'Asia/Manila')
          else null
        end as event_mnl
      from public.daily_activities da
      join public.user_profiles up
        on up.organization_id = da.organization_id
       and up.is_active = true
       and (
         da.logged_by = up.id
         or (up.operator_id is not null and da.lead_operator_id = up.operator_id)
       )
      where coalesce(da.is_sample, false) = false
        and da.activity_date between (v_min_date - 1) and (v_today + 1)
        and (p_target_user_id is null or up.id = p_target_user_id)
        -- Skip any activity already claimed by a submitted/checked/returned report for this person.
        and not exists (
          select 1
          from public.accomplishment_reports ar
          where ar.organization_id = da.organization_id
            and coalesce(ar.is_sample, false) = false
            and ar.status in ('submitted', 'checked', 'returned')
            and ar.report_date between (da.activity_date - 1) and (da.activity_date + 1)
            and (
              ar.submitted_by = up.id
              or (up.operator_id is not null and ar.operator_id = up.operator_id)
            )
            and jsonb_typeof(ar.entries) = 'array'
            and exists (
              select 1
              from jsonb_array_elements(ar.entries) elem
              where elem->>'source_activity_id' = da.id::text
            )
        )
    ),
    attributed as (
      select
        ra.organization_id,
        ra.user_id,
        ra.operator_id,
        ra.activity_id,
        coalesce(
          -- 1. Standard 60m early-in / 90m late-out shift window across [d-1, d, d+1]
          (
            select sa.schedule_date
            from public.schedule_assignments sa
            join public.shift_types st on st.id = sa.shift_type_id
            left join public.area_codes ac on ac.id = sa.area_code_id
            cross join lateral (
              select
                (sa.schedule_date::timestamp + st.start_time) as core_start,
                ((case when st.end_time > st.start_time then sa.schedule_date else sa.schedule_date + 1 end)::timestamp + st.end_time) as core_end
            ) w
            where ra.operator_id is not null
              and ra.event_mnl is not null
              and sa.organization_id = ra.organization_id
              and sa.operator_id = ra.operator_id
              and sa.schedule_date between (ra.activity_date - 1) and (ra.activity_date + 1)
              and coalesce(st.is_off, false) = false
              and coalesce(ac.category, '') not in ('rest', 'leave', 'holiday')
              and st.start_time is not null
              and st.end_time is not null
              and st.start_time <> st.end_time
              and ra.event_mnl >= (w.core_start - interval '60 minutes')
              and ra.event_mnl <= (w.core_end + interval '90 minutes')
            order by
              (case when ra.act_shift_id is not null and ra.act_shift_id = st.id then 0 else 1 end) asc,
              (
                case
                  when ra.event_mnl between w.core_start and w.core_end then 0
                  when ra.event_mnl < w.core_start then extract(epoch from (w.core_start - ra.event_mnl))
                  else extract(epoch from (ra.event_mnl - w.core_end))
                end
              ) asc,
              w.core_start asc
            limit 1
          ),
          -- 2. Off/Rest-day spillover: when activity_date has no working shift, snap extended duty
          --    wrap-ups to d-1 (up to 3h, or 4h with matching shift tag) or early starts to d+1 (up to 2h/3h).
          (
            select sa.schedule_date
            from public.schedule_assignments sa
            join public.shift_types st on st.id = sa.shift_type_id
            left join public.area_codes ac on ac.id = sa.area_code_id
            cross join lateral (
              select
                (sa.schedule_date::timestamp + st.start_time) as core_start,
                ((case when st.end_time > st.start_time then sa.schedule_date else sa.schedule_date + 1 end)::timestamp + st.end_time) as core_end
            ) w
            where ra.operator_id is not null
              and ra.event_mnl is not null
              and not exists (
                select 1
                from public.schedule_assignments sa_same
                join public.shift_types st_same on st_same.id = sa_same.shift_type_id
                left join public.area_codes ac_same on ac_same.id = sa_same.area_code_id
                where sa_same.organization_id = ra.organization_id
                  and sa_same.operator_id = ra.operator_id
                  and sa_same.schedule_date = ra.activity_date
                  and coalesce(st_same.is_off, false) = false
                  and coalesce(ac_same.category, '') not in ('rest', 'leave', 'holiday')
              )
              and sa.organization_id = ra.organization_id
              and sa.operator_id = ra.operator_id
              and sa.schedule_date in (ra.activity_date - 1, ra.activity_date + 1)
              and coalesce(st.is_off, false) = false
              and coalesce(ac.category, '') not in ('rest', 'leave', 'holiday')
              and st.start_time is not null
              and st.end_time is not null
              and st.start_time <> st.end_time
              and (
                (
                  sa.schedule_date = ra.activity_date - 1
                  and ra.event_mnl >= w.core_start
                  and ra.event_mnl <= w.core_end + (
                    case when ra.act_shift_id = st.id then interval '240 minutes' else interval '180 minutes' end
                  )
                )
                or (
                  sa.schedule_date = ra.activity_date + 1
                  and ra.event_mnl <= w.core_end
                  and ra.event_mnl >= w.core_start - (
                    case when ra.act_shift_id = st.id then interval '180 minutes' else interval '120 minutes' end
                  )
                )
              )
            order by sa.schedule_date asc
            limit 1
          ),
          ra.activity_date
        ) as effective_date
      from raw_acts ra
    )
    select
      a.organization_id,
      a.user_id,
      a.operator_id,
      a.effective_date as activity_date,
      count(distinct a.activity_id)::integer as log_count
    from attributed a
    where a.effective_date between v_min_date and v_today
    group by a.organization_id, a.user_id, a.operator_id, a.effective_date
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
      left join public.area_codes ac on ac.id = sa.area_code_id
      where sa.organization_id = v_rec.organization_id
        and sa.operator_id = v_rec.operator_id
        and sa.schedule_date = v_rec.activity_date
        and coalesce(st.is_off, false) = false
        and coalesce(ac.category, '') not in ('rest', 'leave', 'holiday')
      limit 1;
    end if;

    if v_shift_start is not null and v_shift_end is not null and v_shift_start <> v_shift_end then
      if v_shift_end > v_shift_start then
        v_shift_end_mnl := (v_rec.activity_date::timestamp + v_shift_end);
      else
        v_shift_end_mnl := ((v_rec.activity_date + 1)::timestamp + v_shift_end);
      end if;
    else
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

-- Update setup_health() monotonically with migration 079 probe.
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
    (78, 'send_accomplishment_nudge()', to_regproc('public.send_accomplishment_nudge') is not null),
    (79, 'shift-window accomplishment reminders', coalesce(
      pg_get_functiondef(to_regproc('public.generate_accomplishment_reminders')) ilike '%source_activity_id%', false))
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
