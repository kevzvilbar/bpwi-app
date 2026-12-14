-- 084: Proxy-logged activity editing for Lead Operators & lead-first accomplishment attribution.
--  1. Updates `"daily_activities update"` RLS so an assigned `lead_operator_id` (`current_operator_id()`)
--     can edit unverified real activity logs created on their behalf (e.g., by an admin), while keeping
--     `"daily_activities delete"` creator/admin-only and preserving `071` creator/verification guards.
--  2. Updates `generate_accomplishment_reminders()` so when `lead_operator_id` is set on a log,
--     accomplishment reminders target only that Lead Operator (and only fall back to `logged_by` when
--     `lead_operator_id` is null), preventing admin/proxy submitters from being flagged as Missing.
--  3. Registers migration `084` probes in `public.setup_health_probes`.

-- 1. Allow assigned Lead Operator to update non-sample, unverified activity logs ----------------
drop policy if exists "daily_activities update" on public.daily_activities;
create policy "daily_activities update" on public.daily_activities
  for update using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (not is_sample and current_role_name() in ('scheduler', 'manager'))
      or (
        not is_sample
        and current_role_name() = 'operator'
        and (
          logged_by = auth.uid()
          or (current_operator_id() is not null and lead_operator_id = current_operator_id())
        )
      )
      or (is_sample and current_role_name() = 'manager' and logged_by = auth.uid())
    )
  ) with check (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (not is_sample and current_role_name() in ('scheduler', 'manager'))
      or (
        not is_sample
        and current_role_name() = 'operator'
        and (
          logged_by = auth.uid()
          or (current_operator_id() is not null and lead_operator_id = current_operator_id())
        )
      )
      or (is_sample and current_role_name() = 'manager' and logged_by = auth.uid())
    )
  );

-- 2. Attribute accomplishment reminders to Lead Operator first (logged_by fallback only when null)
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
         (da.lead_operator_id is not null and up.operator_id is not null and da.lead_operator_id = up.operator_id)
         or (da.lead_operator_id is null and da.logged_by = up.id)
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
          -- 2. Off/Rest-day spillover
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

-- 3. Register migration 084 probes ---------------------------------------------------------------
insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (84, 'daily_activities lead operator edit policy', 'policy_qual_ilike',
    '{"table":"daily_activities","policy":"daily_activities update","pattern":"%lead_operator_id%"}'::jsonb),
  (84, 'lead-first accomplishment reminders', 'function_def_ilike',
    '{"function":"generate_accomplishment_reminders","pattern":"%da.lead_operator_id is null and da.logged_by = up.id%"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
