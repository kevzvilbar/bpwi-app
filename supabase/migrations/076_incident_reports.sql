-- Migration 076: Incident Reports (BPHRD-F-0043)
--
--   1. Adds `public.incident_reports` with Draft -> Submitted -> Noted / Returned workflow.
--   2. Enforces role-scoped RLS: operators read/write only their own reports; Heads (`manager`)
--      and Admins read and review all organization incident reports.
--   3. Stamps `prepared_signature_data` and `noted_signature_data` strictly server-side from
--      private `public.user_signatures` via `guard_incident_report_row()`, locks noted reports
--      against modification, and prevents reviewer tampering with submitted narratives.
--   4. Sends in-app notifications on submit, note, and return, and logs all writes to `audit_logs`.
--   5. Extends `activity-media` storage RLS for private `incident-*` photo attachments.
--   6. Extends `setup_health()` with migration 076 probes while preserving 073's JWT caller check.

create table if not exists public.incident_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'returned', 'noted')),
  reported_by uuid references auth.users(id) on delete set null,
  reporter_operator_id uuid references public.operators(id) on delete set null,
  assigned_superior_id uuid references auth.users(id) on delete set null,
  involved_operator_ids uuid[] not null default '{}',
  involved_employees text not null default '',
  position text not null default '',
  division_dept text not null default '',
  immediate_superior text not null default '',
  site_or_well text,
  location text not null default 'ILOILO',
  incident_date date not null default ((now() at time zone 'Asia/Manila')::date),
  incident_time text not null default '',
  incident_details text not null default '',
  incident_causes text not null default '',
  immediate_action_plan text not null default '',
  follow_up_recommendation text not null default '',
  prepared_by_name text not null default '',
  prepared_signature_data text,
  submitted_at timestamptz,
  noted_by uuid references auth.users(id) on delete set null,
  noted_at timestamptz,
  noted_by_name text,
  noted_signature_data text,
  return_note text,
  photo_urls text[] not null default '{}',
  photo_storage_paths text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint incident_reports_photos_max_chk check (
    coalesce(array_length(photo_urls, 1), 0) <= 4
    and coalesce(array_length(photo_storage_paths, 1), 0) <= 4
  )
);

create index if not exists idx_incident_reports_org_date
  on public.incident_reports (organization_id, incident_date desc, created_at desc);

create index if not exists idx_incident_reports_org_reporter
  on public.incident_reports (organization_id, reported_by, created_at desc);

create index if not exists idx_incident_reports_org_status
  on public.incident_reports (organization_id, status);

alter table public.incident_reports enable row level security;

revoke all on public.incident_reports from public, anon;
grant select, insert, update, delete on public.incident_reports to authenticated, service_role;

drop policy if exists "incident_reports read" on public.incident_reports;
create policy "incident_reports read" on public.incident_reports
  for select to authenticated
  using (
    organization_id = current_org()
    and (
      current_role_name() in ('admin', 'manager')
      or reported_by = auth.uid()
    )
  );

drop policy if exists "incident_reports insert" on public.incident_reports;
create policy "incident_reports insert" on public.incident_reports
  for insert to authenticated
  with check (
    organization_id = current_org()
    and current_role_name() in ('admin', 'manager', 'operator', 'scheduler')
    and (
      reported_by = auth.uid()
      or (current_role_name() = 'admin' and reported_by is not null)
    )
  );

drop policy if exists "incident_reports update" on public.incident_reports;
create policy "incident_reports update" on public.incident_reports
  for update to authenticated
  using (
    organization_id = current_org()
    and (
      current_role_name() in ('admin', 'manager')
      or (reported_by = auth.uid() and status in ('draft', 'returned'))
    )
  )
  with check (
    organization_id = current_org()
    and (
      current_role_name() in ('admin', 'manager')
      or (reported_by = auth.uid() and status in ('draft', 'submitted', 'returned'))
    )
  );

drop policy if exists "incident_reports delete" on public.incident_reports;
create policy "incident_reports delete" on public.incident_reports
  for delete to authenticated
  using (
    organization_id = current_org()
    and (
      current_role_name() = 'admin'
      or (reported_by = auth.uid() and status = 'draft')
    )
  );

-- 2. Integrity & server-bound signature trigger -----------------------------------------------
create or replace function public.guard_incident_report_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_caller_name text;
  v_caller_sig text;
begin
  new.involved_employees := btrim(coalesce(new.involved_employees, ''));
  new.position := btrim(coalesce(new.position, ''));
  new.division_dept := btrim(coalesce(new.division_dept, ''));
  new.immediate_superior := btrim(coalesce(new.immediate_superior, ''));
  new.site_or_well := nullif(btrim(coalesce(new.site_or_well, '')), '');
  new.location := coalesce(nullif(btrim(coalesce(new.location, '')), ''), 'ILOILO');
  new.incident_time := btrim(coalesce(new.incident_time, ''));
  new.incident_details := btrim(coalesce(new.incident_details, ''));
  new.incident_causes := btrim(coalesce(new.incident_causes, ''));
  new.immediate_action_plan := btrim(coalesce(new.immediate_action_plan, ''));
  new.follow_up_recommendation := btrim(coalesce(new.follow_up_recommendation, ''));
  new.prepared_by_name := btrim(coalesce(new.prepared_by_name, ''));
  new.noted_by_name := nullif(btrim(coalesce(new.noted_by_name, '')), '');
  new.return_note := nullif(btrim(coalesce(new.return_note, '')), '');
  new.involved_operator_ids := coalesce(new.involved_operator_ids, '{}');
  new.photo_urls := coalesce(new.photo_urls, '{}');
  new.photo_storage_paths := coalesce(new.photo_storage_paths, '{}');

  if v_uid is not null then
    v_role := current_role_name();
    select full_name into v_caller_name from public.user_profiles where id = v_uid;
    select signature_data into v_caller_sig from public.user_signatures where user_id = v_uid;
  end if;

  if tg_op = 'INSERT' then
    if v_uid is not null then
      if v_role not in ('admin', 'manager', 'operator', 'scheduler') then
        raise exception 'Your role cannot file incident reports' using errcode = '42501';
      end if;
      if v_role <> 'admin' or new.reported_by is null then
        new.reported_by := v_uid;
      end if;
      if new.status not in ('draft', 'submitted') then
        raise exception 'Incident reports must start as draft or submitted' using errcode = '42501';
      end if;
      new.noted_by := null;
      new.noted_at := null;
      new.noted_by_name := null;
      new.noted_signature_data := null;
      new.return_note := null;

      if new.status = 'submitted' then
        if new.involved_employees = '' or new.incident_details = '' or new.incident_causes = '' or new.immediate_action_plan = '' then
          raise exception 'Involved employee(s), incident details, causes, and immediate action plan are required to submit'
            using errcode = '22023';
        end if;
        new.submitted_at := now();
        if new.prepared_by_name = '' then
          new.prepared_by_name := coalesce(nullif(btrim(v_caller_name), ''), 'Staff');
        end if;
        new.prepared_signature_data := v_caller_sig;
      else
        new.submitted_at := null;
        new.prepared_signature_data := null;
        if new.prepared_by_name = '' and v_caller_name is not null then
          new.prepared_by_name := btrim(v_caller_name);
        end if;
      end if;
    end if;

    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE path
  new.organization_id := old.organization_id;
  new.created_at := old.created_at;
  if v_uid is not null then
    new.reported_by := old.reported_by;
  end if;

  if v_uid is not null then
    if old.status = 'noted' then
      raise exception 'Noted incident reports are locked and cannot be modified' using errcode = '42501';
    end if;

    if old.status in ('draft', 'returned') then
      if old.reported_by is distinct from v_uid and v_role <> 'admin' then
        raise exception 'Only the reporter can edit a draft or returned incident report' using errcode = '42501';
      end if;
      if new.status = 'noted' then
        raise exception 'Submit the incident report before it can be noted' using errcode = '42501';
      end if;
      if old.status = 'draft' and new.status not in ('draft', 'submitted') then
        raise exception 'Draft incident reports can only remain draft or be submitted' using errcode = '42501';
      end if;
      if old.status = 'returned' and new.status not in ('returned', 'submitted') then
        raise exception 'Returned incident reports can only be edited or resubmitted' using errcode = '42501';
      end if;

      new.noted_by := null;
      new.noted_at := null;
      new.noted_by_name := null;
      new.noted_signature_data := null;

      if new.status = 'submitted' then
        if new.involved_employees = '' or new.incident_details = '' or new.incident_causes = '' or new.immediate_action_plan = '' then
          raise exception 'Involved employee(s), incident details, causes, and immediate action plan are required to submit'
            using errcode = '22023';
        end if;
        new.submitted_at := now();
        new.return_note := null;
        if new.prepared_by_name = '' then
          new.prepared_by_name := coalesce(nullif(btrim(v_caller_name), ''), 'Staff');
        end if;
        new.prepared_signature_data := v_caller_sig;
      else
        new.submitted_at := null;
        new.prepared_signature_data := null;
        new.return_note := old.return_note;
      end if;

    elsif old.status = 'submitted' then
      if v_role not in ('admin', 'manager') then
        raise exception 'Only department heads or admins can review submitted incident reports' using errcode = '42501';
      end if;

      if new.involved_employees is distinct from old.involved_employees
         or new.position is distinct from old.position
         or new.division_dept is distinct from old.division_dept
         or new.immediate_superior is distinct from old.immediate_superior
         or new.site_or_well is distinct from old.site_or_well
         or new.location is distinct from old.location
         or new.incident_date is distinct from old.incident_date
         or new.incident_time is distinct from old.incident_time
         or new.incident_details is distinct from old.incident_details
         or new.incident_causes is distinct from old.incident_causes
         or new.immediate_action_plan is distinct from old.immediate_action_plan
         or new.follow_up_recommendation is distinct from old.follow_up_recommendation
         or new.prepared_by_name is distinct from old.prepared_by_name
         or new.prepared_signature_data is distinct from old.prepared_signature_data
         or new.submitted_at is distinct from old.submitted_at
         or new.photo_urls is distinct from old.photo_urls
         or new.photo_storage_paths is distinct from old.photo_storage_paths then
        raise exception 'Submitted incident report contents cannot be altered during review; return the report for revision instead'
          using errcode = '42501';
      end if;

      if new.status = 'noted' then
        if old.reported_by = v_uid and v_role <> 'admin' then
          raise exception 'You cannot note your own incident report; ask another department head or admin to review it'
            using errcode = '42501';
        end if;
        new.noted_by := v_uid;
        new.noted_at := now();
        new.noted_by_name := coalesce(new.noted_by_name, nullif(btrim(v_caller_name), ''), 'Department Head');
        new.noted_signature_data := v_caller_sig;
        new.return_note := null;
      elsif new.status = 'returned' then
        if new.return_note is null then
          raise exception 'Please provide a return note explaining what needs revision' using errcode = '22023';
        end if;
        new.noted_by := null;
        new.noted_at := null;
        new.noted_by_name := null;
        new.noted_signature_data := null;
      else
        raise exception 'Submitted incident reports can only be noted or returned for revision' using errcode = '42501';
      end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

revoke all on function public.guard_incident_report_row() from public, anon, authenticated;
grant execute on function public.guard_incident_report_row() to service_role;

drop trigger if exists trg_incident_reports_guard on public.incident_reports;
create trigger trg_incident_reports_guard
  before insert or update on public.incident_reports
  for each row execute function public.guard_incident_report_row();

-- 3. In-app notifications & audit trail -------------------------------------------------------
create or replace function public.notify_on_incident_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' and new.status = 'submitted')
     or (tg_op = 'UPDATE' and new.status = 'submitted' and old.status is distinct from 'submitted') then
    insert into public.notifications (organization_id, user_id, kind, title, body, href)
    select
      new.organization_id,
      up.id,
      'incident_submitted',
      'New Incident Report',
      coalesce(nullif(new.prepared_by_name, ''), 'Staff')
        || ' filed BPHRD-F-0043 (' || new.incident_date::text || ' · ' || coalesce(nullif(new.location, ''), 'ILOILO') || ')',
      '/incidents'
    from public.user_profiles up
    where up.organization_id = new.organization_id
      and up.is_active = true
      and (
        up.role in ('admin', 'manager')
        or up.id = new.assigned_superior_id
      )
      and up.id is distinct from new.reported_by;

  elsif tg_op = 'UPDATE' and new.status = 'noted' and old.status is distinct from 'noted' then
    if new.reported_by is not null and new.reported_by is distinct from new.noted_by then
      insert into public.notifications (organization_id, user_id, kind, title, body, href)
      values (
        new.organization_id,
        new.reported_by,
        'incident_noted',
        'Incident Report Noted',
        coalesce(nullif(new.noted_by_name, ''), 'Department Head')
          || ' noted your incident report for ' || new.incident_date::text,
        '/incidents'
      );
    end if;

  elsif tg_op = 'UPDATE' and new.status = 'returned' and old.status is distinct from 'returned' then
    if new.reported_by is not null then
      insert into public.notifications (organization_id, user_id, kind, title, body, href)
      values (
        new.organization_id,
        new.reported_by,
        'incident_returned',
        'Incident Report Returned',
        coalesce(nullif(new.return_note, ''), 'Please review and update your incident report for ' || new.incident_date::text),
        '/incidents'
      );
    end if;
  end if;

  return new;
end $$;

revoke all on function public.notify_on_incident_report() from public, anon, authenticated;
grant execute on function public.notify_on_incident_report() to service_role;

drop trigger if exists trg_notify_incident_report on public.incident_reports;
create trigger trg_notify_incident_report
  after insert or update of status on public.incident_reports
  for each row execute function public.notify_on_incident_report();

drop trigger if exists audit_incident_reports on public.incident_reports;
create trigger audit_incident_reports
  after insert or update or delete on public.incident_reports
  for each row execute function public.log_audit();

-- 4. Private Storage policies for incident-* attachments in `activity-media` ------------------
create or replace function public.activity_media_is_referenced(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.daily_activities da
    where da.organization_id = public.current_org()
      and (
        da.photo_storage_paths @> array[p_name]
        or exists (
          select 1
          from unnest(da.photo_urls) u
          where regexp_replace(substring(u from 'path=([^&#]+)'), '%2[Ff]', '/', 'g') = p_name
             or regexp_replace(substring(u from '/activity-media/([^?#]+)'), '%2[Ff]', '/', 'g') = p_name
        )
      )
  )
  or exists (
    select 1
    from public.pavia_plant_daily_readings pr
    where pr.organization_id = public.current_org()
      and pr.meter_photo_storage_paths @> array[p_name]
  )
  or exists (
    select 1
    from public.incident_reports ir
    where ir.organization_id = public.current_org()
      and ir.photo_storage_paths @> array[p_name]
  );
$$;

revoke all on function public.activity_media_is_referenced(text) from public, anon;
grant execute on function public.activity_media_is_referenced(text) to authenticated;

do $$
declare
  v_has_owner boolean;
  v_unattached_expr text;
  v_mgr_delete_owner text;
begin
  if to_regclass('storage.objects') is not null then
    select exists (
      select 1
      from information_schema.columns
      where table_schema = 'storage'
        and table_name = 'objects'
        and column_name = 'owner'
    ) into v_has_owner;

    v_unattached_expr := case
      when v_has_owner then
        $expr$owner = auth.uid() or public.current_role_name() in ('admin', 'scheduler')$expr$
      else
        $expr$public.current_role_name() in ('admin', 'scheduler')$expr$
    end;

    v_mgr_delete_owner := case
      when v_has_owner then 'and owner = auth.uid()'
      else ''
    end;

    execute 'drop policy if exists "activity-media org read" on storage.objects';
    execute format(
      $policy$
      create policy "activity-media org read" on storage.objects
        for select to authenticated
        using (
          bucket_id = 'activity-media'
          and split_part(name, '/', 1) = public.current_org()::text
          and (
            exists (
              select 1
              from public.daily_activities da
              where da.organization_id = public.current_org()
                and (
                  da.photo_storage_paths @> array[name]
                  or exists (
                    select 1
                    from unnest(da.photo_urls) u
                    where regexp_replace(substring(u from 'path=([^&#]+)'), '%%2[Ff]', '/', 'g') = name
                       or regexp_replace(substring(u from '/activity-media/([^?#]+)'), '%%2[Ff]', '/', 'g') = name
                  )
                )
            )
            or exists (
              select 1
              from public.pavia_plant_daily_readings pr
              where pr.organization_id = public.current_org()
                and pr.meter_photo_storage_paths @> array[name]
            )
            or exists (
              select 1
              from public.incident_reports ir
              where ir.organization_id = public.current_org()
                and ir.photo_storage_paths @> array[name]
            )
            or (
              not public.activity_media_is_referenced(name)
              and (%s)
            )
          )
        )
      $policy$,
      v_unattached_expr
    );

    drop policy if exists "activity-media operator admin insert" on storage.objects;
    create policy "activity-media operator admin insert" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'activity-media'
        and split_part(name, '/', 1) = public.current_org()::text
        and exists (
          select 1 from public.user_profiles
          where id = auth.uid() and is_active
            and (
              role in ('operator', 'admin')
              or (
                role = 'manager'
                and (
                  split_part(name, '/', 3) like 'sample-%'
                  or split_part(name, '/', 3) like 'pavia-meter-%'
                  or split_part(name, '/', 3) like 'incident-%'
                )
              )
              or (
                role = 'scheduler'
                and split_part(name, '/', 3) like 'incident-%'
              )
            )
        )
      );

    execute 'drop policy if exists "activity-media purge delete" on storage.objects';
    execute format(
      $policy$
      create policy "activity-media purge delete" on storage.objects
        for delete to authenticated
        using (
          bucket_id = 'activity-media'
          and split_part(name, '/', 1) = public.current_org()::text
          and exists (
            select 1 from public.user_profiles
            where id = auth.uid() and is_active
              and (
                role in ('admin', 'scheduler')
                or (
                  role = 'manager'
                  and (
                    (
                      split_part(name, '/', 3) like 'sample-%%'
                      and not public.activity_media_is_protected(name, 'manager')
                    )
                    or (
                      split_part(name, '/', 3) like 'incident-%%'
                      %s
                      and not public.activity_media_is_referenced(name)
                    )
                  )
                )
                or (
                  role = 'operator'
                  %s
                  and not public.activity_media_is_protected(name, 'operator')
                )
              )
          )
        )
      $policy$,
      v_mgr_delete_owner,
      v_mgr_delete_owner
    );
  end if;
exception when others then
  null;
end $$;

-- 5. Extend setup_health() with migration 076 probes (preserving 073 caller check) ------------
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
    (76, 'notify_on_incident_report()', to_regproc('public.notify_on_incident_report') is not null)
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
