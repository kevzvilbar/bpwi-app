-- 104: Late entry and date/time correction.
--   * Non-admins may date a new log today or up to 3 days back (was 14). Admins are not limited.
--     Editing an existing flagged log is unaffected.
--   * correct_activity_time(): an admin fixes the date and time of an unverified log, giving a reason.
--     The previous values are kept in daily_activity_revisions.

alter table public.daily_activity_revisions
  add column if not exists previous_activity_date date,
  add column if not exists previous_started_at timestamptz,
  add column if not exists previous_completed_at timestamptz,
  add column if not exists correction_reason text;

create or replace function public.touch_daily_activities_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_manila_today date;
  v_caller_sig text;
begin
  if auth.uid() is not null and not can_verify_activity() then
    if tg_op = 'INSERT' then
      if new.status not in ('draft', 'submitted') then
        raise exception 'Operators may only insert draft or submitted activity logs' using errcode = '42501';
      end if;
      if new.verified_by is not null or new.verified_at is not null or new.review_note is not null
         or new.verified_signature_data is not null then
        raise exception 'Operators cannot set verification fields on insert' using errcode = '42501';
      end if;
      if new.logged_by is distinct from auth.uid() then
        raise exception 'Operators can only log activities under their own user ID' using errcode = '42501';
      end if;
      if coalesce(new.photo_hold, false) or new.photo_hold_by is not null or new.photo_hold_at is not null then
        raise exception 'Only supervisors can place an evidence photo hold' using errcode = '42501';
      end if;
    elsif tg_op = 'UPDATE' then
      if old.status = 'verified' then
        raise exception 'Verified activity logs cannot be modified by operators' using errcode = '42501';
      end if;
      if new.status in ('verified', 'flagged') and new.status is distinct from old.status then
        raise exception 'Only admins, schedulers, or department heads can verify or flag activities' using errcode = '42501';
      end if;
      if new.verified_by is distinct from old.verified_by
         or new.verified_at is distinct from old.verified_at
         or new.review_note is distinct from old.review_note
         or new.verified_signature_data is distinct from old.verified_signature_data then
        raise exception 'Only supervisors can modify verification fields' using errcode = '42501';
      end if;
      if new.logged_by is distinct from old.logged_by then
        raise exception 'Activity log creator cannot be reassigned' using errcode = '42501';
      end if;
      if new.photo_hold is distinct from old.photo_hold
         or new.photo_hold_by is distinct from old.photo_hold_by
         or new.photo_hold_at is distinct from old.photo_hold_at then
        raise exception 'Only supervisors can modify photo holds' using errcode = '42501';
      end if;
    end if;
  end if;

  -- Lock activity creator on UPDATE for all authenticated callers so no role can reassign `logged_by` to self-verify
  if tg_op = 'UPDATE' and auth.uid() is not null and old.logged_by is not null and new.logged_by is distinct from old.logged_by then
    raise exception 'Activity log creator cannot be reassigned' using errcode = '42501';
  end if;

  -- Bind `prepared_signature_data` strictly to caller's private profile signature and lock after submission
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.prepared_signature_data is not null then
        select signature_data into v_caller_sig
          from public.user_signatures
         where user_id = auth.uid();
        new.prepared_signature_data := v_caller_sig;
      end if;
    elsif tg_op = 'UPDATE' and new.prepared_signature_data is distinct from old.prepared_signature_data then
      if old.status not in ('draft', 'flagged') then
        raise exception 'Prepared signature cannot be modified after submission' using errcode = '42501';
      end if;
      if old.logged_by is distinct from auth.uid() then
        raise exception 'Only the activity creator can update the prepared signature' using errcode = '42501';
      end if;
      if new.prepared_signature_data is not null then
        select signature_data into v_caller_sig
          from public.user_signatures
         where user_id = auth.uid();
        new.prepared_signature_data := v_caller_sig;
      end if;
    end if;
  end if;

  -- Server-bind `verified_by` and `verified_signature_data` from caller's `user_signatures`, blocking self-verification
  -- (exception: an admin may verify a real proxy log created on behalf of another assigned lead operator)
  if new.status = 'verified' then
    if tg_op = 'INSERT' or old.status is distinct from 'verified' then
      if auth.uid() is not null then
        if new.logged_by = auth.uid() or (tg_op = 'UPDATE' and old.logged_by = auth.uid()) then
          if not (
            current_role_name() = 'admin'
            and not coalesce(new.is_sample, false)
            and new.lead_operator_id is not null
            and (tg_op = 'INSERT' or old.lead_operator_id is not null)
            and new.lead_operator_id is distinct from current_operator_id()
            and (tg_op = 'INSERT' or old.lead_operator_id is distinct from current_operator_id())
          ) then
            raise exception 'You cannot verify your own activity log' using errcode = '42501';
          end if;
        end if;
        new.verified_by := auth.uid();
        select signature_data into new.verified_signature_data
          from public.user_signatures
         where user_id = auth.uid();
      end if;
    else
      new.verified_by := old.verified_by;
      new.verified_signature_data := old.verified_signature_data;
    end if;
  else
    new.verified_signature_data := null;
  end if;

  if tg_op = 'INSERT' then
    new.received_at := now();
    if auth.uid() is not null
       and current_role_name() is distinct from 'admin'
       and not coalesce(new.is_sample, false) then
      v_manila_today := (now() at time zone 'Asia/Manila')::date;
      if new.activity_date < (v_manila_today - 3) or new.activity_date > v_manila_today then
        raise exception 'Activity date (%) must be within the last 3 days and not in the future (Manila date %). Ask an admin to enter older logs.',
          new.activity_date, v_manila_today
          using errcode = '22023';
      end if;
    end if;
    if not coalesce(new.is_sample, false)
       and new.activity_type in ('meter_test', 'leak_repair')
       and (coalesce(array_length(new.photo_urls, 1), 0) > 0 or coalesce(array_length(new.photo_storage_paths, 1), 0) > 0)
       and new.photos_expires_at is null then
      new.photos_expires_at := now() + interval '180 days';
    end if;
  elsif tg_op = 'UPDATE' then
    new.received_at := old.received_at;
    new.created_at := old.created_at;
    if auth.uid() is not null
       and current_role_name() is distinct from 'admin'
       and new.activity_date is distinct from old.activity_date then
      raise exception 'Only admins can change activity_date after submission' using errcode = '42501';
    end if;

    -- Record an immutable revision snapshot when a flagged log is edited & resubmitted
    if old.status = 'flagged'
       and new.status = 'submitted'
       and (
         new.status is distinct from old.status
         or new.details is distinct from old.details
         or new.notes is distinct from old.notes
         or new.site_or_well is distinct from old.site_or_well
       ) then
      new.revision_count := coalesce(old.revision_count, 0) + 1;
      new.resubmitted_at := now();
      insert into daily_activity_revisions (
        organization_id,
        activity_id,
        revision_no,
        edited_by,
        previous_status,
        previous_review_note,
        previous_site_or_well,
        previous_notes,
        previous_details
      ) values (
        old.organization_id,
        old.id,
        new.revision_count,
        auth.uid(),
        old.status,
        old.review_note,
        old.site_or_well,
        old.notes,
        coalesce(old.details, '{}'::jsonb)
      ) on conflict (activity_id, revision_no) do nothing;
    else
      if auth.uid() is not null and current_role_name() is distinct from 'admin' then
        new.revision_count := coalesce(old.revision_count, 0);
        new.resubmitted_at := old.resubmitted_at;
      end if;
    end if;

    new.updated_at := now();
  end if;

  if not coalesce(new.is_sample, false) and new.photos_expires_at is not null then
    new.photos_expires_at := least(new.photos_expires_at, coalesce(new.created_at, now()) + interval '365 days');
  end if;

  return new;
end $$;

create or replace function public.correct_activity_time(
  p_activity_id uuid,
  p_date date,
  p_started_at timestamptz,
  p_completed_at timestamptz,
  p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_row public.daily_activities%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_no int;
begin
  if auth.uid() is null or current_role_name() is distinct from 'admin' then
    raise exception 'Only admins can correct the date or time of a log' using errcode = '42501';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Give a reason for the correction' using errcode = '22023';
  end if;
  if p_date is null or p_completed_at is null then
    raise exception 'Date and time are required' using errcode = '22023';
  end if;
  if p_completed_at > now() + interval '5 minutes' or p_date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'The corrected time cannot be in the future' using errcode = '22023';
  end if;
  if p_started_at > p_completed_at then
    raise exception 'Start time must be before completion time' using errcode = '22023';
  end if;

  select * into v_row from public.daily_activities
   where id = p_activity_id and organization_id = current_org()
     for update;
  if not found then
    raise exception 'Activity log not found' using errcode = 'P0002';
  end if;
  if v_row.status = 'verified' then
    raise exception 'Verified logs cannot be changed' using errcode = '42501';
  end if;
  if v_row.activity_type in ('well_pull_out', 'tank_cleaning') then
    raise exception 'Change the dates inside this report form instead' using errcode = '22023';
  end if;

  v_no := coalesce(v_row.revision_count, 0) + 1;
  insert into public.daily_activity_revisions (
    organization_id, activity_id, revision_no, edited_by, previous_status, previous_review_note,
    previous_site_or_well, previous_notes, previous_details,
    previous_activity_date, previous_started_at, previous_completed_at, correction_reason
  ) values (
    v_row.organization_id, v_row.id, v_no, auth.uid(), v_row.status, v_row.review_note,
    v_row.site_or_well, v_row.notes, coalesce(v_row.details, '{}'::jsonb),
    v_row.activity_date, v_row.started_at, v_row.completed_at, v_reason
  );

  update public.daily_activities
     set activity_date = p_date,
         started_at = p_started_at,
         completed_at = p_completed_at,
         revision_count = v_no,
         details = case
           when activity_type = 'backwash' and p_started_at is not null then
             jsonb_set(coalesce(details, '{}'::jsonb), '{backwashDurationMin}',
               to_jsonb((extract(epoch from p_completed_at - p_started_at) / 60)::int::text))
           else details
         end
   where id = v_row.id;
end $$;

revoke all on function public.correct_activity_time(uuid, date, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.correct_activity_time(uuid, date, timestamptz, timestamptz, text) to authenticated;

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (104, 'daily_activity_revisions.correction_reason','column_exists','{"table":"daily_activity_revisions","column":"correction_reason"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;
