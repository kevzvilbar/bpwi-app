-- 107: A log saved offline that syncs after the 3-day limit (104) is held for an admin instead of being
-- stuck on the operator's phone. Nothing enters daily_activities until an admin approves it.
create table if not exists public.late_log_requests (
  id uuid primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  submitted_by uuid not null references auth.users on delete cascade,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid references auth.users,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.late_log_requests enable row level security;
drop policy if exists late_log_insert_own on public.late_log_requests;
create policy late_log_insert_own on public.late_log_requests for insert to authenticated
  with check (submitted_by = auth.uid() and organization_id = current_org()
              and status = 'pending' and decided_by is null and decided_at is null);
drop policy if exists late_log_select on public.late_log_requests;
create policy late_log_select on public.late_log_requests for select to authenticated
  using (organization_id = current_org() and (submitted_by = auth.uid() or current_role_name() = 'admin'));
revoke all on public.late_log_requests from public, anon, authenticated;
grant select, insert on public.late_log_requests to authenticated;
grant all on public.late_log_requests to service_role;

create or replace function public.notify_late_log_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (organization_id, user_id, kind, title, body, href)
  select new.organization_id, u.id, 'late_log', 'Late log waiting for an admin',
         'A log for ' || coalesce(new.payload->>'activity_date', 'an earlier day') || ' synced after the 3-day limit.',
         '/activities'
    from public.user_profiles u
   where u.organization_id = new.organization_id and u.is_active
     and (u.role = 'admin' or u.id = new.submitted_by);
  return new;
end $$;
revoke all on function public.notify_late_log_request() from public, anon, authenticated;
drop trigger if exists notify_late_log_request on public.late_log_requests;
create trigger notify_late_log_request after insert on public.late_log_requests
for each row execute function public.notify_late_log_request();

create or replace function public.decide_late_log(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.late_log_requests%rowtype;
  d jsonb;
  cols text;
  v_jo uuid;
  v_pm uuid;
begin
  if auth.uid() is null or current_role_name() is distinct from 'admin' then
    raise exception 'Only admins can decide late logs' using errcode = '42501';
  end if;
  select * into r from public.late_log_requests
   where id = p_id and organization_id = current_org() and status = 'pending' for update;
  if not found then
    raise exception 'This late log is no longer waiting' using errcode = 'P0002';
  end if;

  if p_approve then
    v_jo := nullif(r.payload->>'job_order_id', '')::uuid;
    v_pm := nullif(r.payload->>'pm_task_id', '')::uuid;
    if (v_jo is not null and not exists (select 1 from public.job_orders where id = v_jo and organization_id = r.organization_id))
       or (v_pm is not null and not exists (select 1 from public.pm_tasks where id = v_pm and organization_id = r.organization_id)) then
      raise exception 'The linked job order or PM task no longer exists' using errcode = '23503';
    end if;

    -- The sender's payload never decides ownership, review state or signatures.
    d := (r.payload - array['organization_id','logged_by','status','verified_by','verified_at','review_note',
          'verified_signature_data','prepared_signature_data','photo_hold','photo_hold_by','photo_hold_at',
          'revision_count','resubmitted_at','received_at','updated_at','is_sample','id'])
      || jsonb_build_object('id', r.id, 'organization_id', r.organization_id, 'logged_by', r.submitted_by,
                            'status', 'submitted');
    select string_agg(quote_ident(a.attname), ',') into cols
      from pg_attribute a
     where a.attrelid = 'public.daily_activities'::regclass and a.attnum > 0 and not a.attisdropped
       and a.attgenerated = '' and d ? a.attname::text;
    execute format(
      'insert into public.daily_activities (%1$s) select %1$s from jsonb_populate_record(null::public.daily_activities, $1)',
      cols) using d;

    if v_pm is not null then
      update public.pm_tasks set status = 'done', completed_at = (d->>'activity_date')::date
       where id = v_pm and status = 'planned';
    end if;
    if v_jo is not null then
      if coalesce((r.payload->>'keep_job_order_open')::boolean, false) then
        update public.job_orders set status = 'in_progress', completed_at = null
         where id = v_jo and status <> 'in_progress';
      else
        update public.job_orders
           set status = 'submitted',
               completed_at = coalesce(nullif(d->>'completed_at', '')::timestamptz, now()),
               tat_justification = coalesce(nullif(btrim(r.payload->>'tat_justification'), ''), tat_justification)
         where id = v_jo and status <> 'submitted';
      end if;
    end if;
  end if;

  update public.late_log_requests
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now()
   where id = r.id;
  insert into public.notifications (organization_id, user_id, kind, title, body, href)
  values (r.organization_id, r.submitted_by, 'late_log',
          case when p_approve then 'Late log approved' else 'Late log rejected' end,
          'Your log for ' || coalesce(r.payload->>'activity_date', 'an earlier day')
            || case when p_approve then ' was saved.' else ' was not saved. Ask an admin why.' end,
          '/activities');
end $$;
revoke all on function public.decide_late_log(uuid, boolean) from public, anon;
grant execute on function public.decide_late_log(uuid, boolean) to authenticated;

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (107, 'late_log_requests', 'table_exists', '{"table":"late_log_requests"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;
