-- Accomplishment reports and the activity logs they are built from must agree.
--
-- 1. A report cannot be SENT (status -> submitted, or its rows changed while submitted) while any log it
--    contains is flagged: the head already said that log is wrong, so it has to be corrected first.
-- 2. A report cannot be APPROVED (status -> checked) while any log it contains is not verified yet (flagged,
--    still awaiting review, or a draft): the head's signature would cover text nobody has reviewed.
-- 3. When a head flags a log that is already inside a submitted or approved report, that report goes back to
--    "returned" automatically (an approved one also loses the head's check and signature) with a note naming the
--    log, so it cannot stay approved with a log the head has since marked wrong.
--
-- A report row is linked to its log through entries[].source_activity_id. Pavia meter rows (pavia-meter-<id>),
-- manual rows and ids that are not UUIDs are ignored, and so are sample logs and sample reports.
--
-- SQLSTATE P0410 + message prefix REPORT_LOGS_FLAGGED / REPORT_LOGS_UNVERIFIED is what the app looks for.

create or replace function public.accomplishment_report_blocking_logs(
  p_org uuid, p_entries jsonb, p_mode text
) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(
           format('%s on %s (%s)', a.activity_type, a.activity_date, a.status),
           '; ' order by a.activity_date, a.started_at nulls last, a.id)
  from public.daily_activities a
  where a.organization_id = p_org
    and coalesce(a.is_sample, false) = false
    and a.id in (
      select (e ->> 'source_activity_id')::uuid
      from jsonb_array_elements(case when jsonb_typeof(p_entries) = 'array' then p_entries else '[]'::jsonb end) e
      where e ->> 'source_activity_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    )
    and case p_mode
          when 'submit' then a.status = 'flagged'
          else a.status <> 'verified'
        end
$$;

-- Internal helper for the triggers below. Not callable from the API.
revoke all on function public.accomplishment_report_blocking_logs(uuid, jsonb, text) from public, anon, authenticated;

create or replace function public.guard_accomplishment_report_log_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_mode text;
  v_blocking text;
begin
  if coalesce(new.is_sample, false) then
    return new;
  end if;

  if new.status = 'submitted' then
    if tg_op = 'INSERT' then
      v_mode := 'submit';
    elsif old.status is distinct from 'submitted' or new.entries is distinct from old.entries then
      v_mode := 'submit';
    end if;
  elsif new.status = 'checked' and tg_op = 'UPDATE' and old.status is distinct from 'checked' then
    v_mode := 'approve';
  end if;

  if v_mode is null then
    return new;
  end if;

  v_blocking := public.accomplishment_report_blocking_logs(new.organization_id, new.entries, v_mode);
  if v_blocking is not null then
    if v_mode = 'submit' then
      raise exception 'REPORT_LOGS_FLAGGED: correct the flagged log(s) before sending this report: %', v_blocking
        using errcode = 'P0410';
    end if;
    raise exception 'REPORT_LOGS_UNVERIFIED: review these log(s) before approving this report: %', v_blocking
      using errcode = 'P0410';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_accomplishment_report_log_review on public.accomplishment_reports;
create trigger trg_guard_accomplishment_report_log_review
  before insert or update on public.accomplishment_reports
  for each row execute function public.guard_accomplishment_report_log_review();

create or replace function public.return_reports_for_flagged_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.is_sample, false) then
    return new;
  end if;

  update public.accomplishment_reports r
     set status = 'returned',
         checked_by = null,
         checked_by_name = null,
         checked_by_title = null,
         checked_at = null,
         checked_signature_data = null,
         head_remarks = left(
           'Returned automatically: the log "' || new.activity_type || '" on ' || new.activity_date
             || ' was flagged' || coalesce(' — ' || nullif(btrim(new.review_note), ''), '')
             || '. Correct it, then send the report again.',
           1000)
   where r.organization_id = new.organization_id
     and r.status in ('submitted', 'checked')
     and coalesce(r.is_sample, false) = false
     and r.entries @> jsonb_build_array(jsonb_build_object('source_activity_id', new.id::text));
  return new;
end $$;

revoke all on function public.return_reports_for_flagged_activity() from public, anon, authenticated;

drop trigger if exists trg_return_reports_for_flagged_activity on public.daily_activities;
create trigger trg_return_reports_for_flagged_activity
  after update of status on public.daily_activities
  for each row
  when (new.status = 'flagged' and old.status is distinct from 'flagged')
  execute function public.return_reports_for_flagged_activity();

insert into public.setup_health_probes (migration_num, object_name, probe_kind, spec)
values
  (96, 'accomplishment report log review guard', 'trigger_exists',
    '{"trigger":"trg_guard_accomplishment_report_log_review"}'::jsonb),
  (96, 'return reports for flagged activity', 'trigger_exists',
    '{"trigger":"trg_return_reports_for_flagged_activity"}'::jsonb)
on conflict (migration_num, object_name) do update
set probe_kind = excluded.probe_kind,
    spec = excluded.spec;
