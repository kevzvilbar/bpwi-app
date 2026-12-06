-- 058: User Profile Signatures & Immutable Report / Verification Signature Stamps
--  1. Add saved profile signature (`signature_data`, `signature_updated_at`) to `user_profiles`
--     plus self-scoped `save_my_signature(text)` RPC so operators, schedulers, heads & admins
--     can manage only their own signature.
--  2. Add immutable `prepared_signature_data` and `verified_signature_data` / `checked_signature_data`
--     snapshot columns on `accomplishment_reports`, `daily_activities`, and `job_orders`.
--  3. Harden triggers (`guard_dept_head_real_log_changes`, `touch_daily_activities_updated_at`,
--     `guard_accomplishment_report_integrity`) so only supervisors/reviewers can stamp reviewer
--     signatures, and flagging/undoing/returning clears stale reviewer signature snapshots.

-- 1. User Profiles saved signature + CHECK constraints -------------------------------------------
alter table user_profiles
  add column if not exists signature_data text,
  add column if not exists signature_updated_at timestamptz;

alter table user_profiles drop constraint if exists user_profiles_signature_data_chk;
alter table user_profiles
  add constraint user_profiles_signature_data_chk check (
    signature_data is null
    or (
      length(signature_data) <= 200000
      and signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  );

-- 2. Immutable report/activity/JO signature snapshot columns --------------------------------------
alter table accomplishment_reports
  add column if not exists prepared_signature_data text,
  add column if not exists checked_signature_data text;

alter table accomplishment_reports drop constraint if exists accomplishment_reports_prepared_sig_chk;
alter table accomplishment_reports
  add constraint accomplishment_reports_prepared_sig_chk check (
    prepared_signature_data is null
    or (
      length(prepared_signature_data) <= 200000
      and prepared_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  );

alter table accomplishment_reports drop constraint if exists accomplishment_reports_checked_sig_chk;
alter table accomplishment_reports
  add constraint accomplishment_reports_checked_sig_chk check (
    checked_signature_data is null
    or (
      length(checked_signature_data) <= 200000
      and checked_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  );

-- Keep `daily_activities.signature_data` strictly for Meter Test customer witness signatures.
alter table daily_activities
  add column if not exists prepared_signature_data text,
  add column if not exists verified_signature_data text;

alter table daily_activities drop constraint if exists daily_activities_prepared_sig_chk;
alter table daily_activities
  add constraint daily_activities_prepared_sig_chk check (
    prepared_signature_data is null
    or (
      length(prepared_signature_data) <= 200000
      and prepared_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  );

alter table daily_activities drop constraint if exists daily_activities_verified_sig_chk;
alter table daily_activities
  add constraint daily_activities_verified_sig_chk check (
    verified_signature_data is null
    or (
      length(verified_signature_data) <= 200000
      and verified_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  );

alter table job_orders
  add column if not exists prepared_signature_data text,
  add column if not exists verified_signature_data text;

alter table job_orders drop constraint if exists job_orders_prepared_sig_chk;
alter table job_orders
  add constraint job_orders_prepared_sig_chk check (
    prepared_signature_data is null
    or (
      length(prepared_signature_data) <= 200000
      and prepared_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  );

alter table job_orders drop constraint if exists job_orders_verified_sig_chk;
alter table job_orders
  add constraint job_orders_verified_sig_chk check (
    verified_signature_data is null
    or (
      length(verified_signature_data) <= 200000
      and verified_signature_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  );

-- 3. Self-only save_my_signature() RPC ------------------------------------------------------------
create or replace function public.save_my_signature(p_signature_data text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_clean text;
  v_ts timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required to save signature.' using errcode = '42501';
  end if;

  v_clean := nullif(btrim(coalesce(p_signature_data, '')), '');
  if v_clean is not null then
    if length(v_clean) > 200000 or v_clean !~ '^data:image/(png|webp);base64,[A-Za-z0-9+/=]+$' then
      raise exception 'Signature must be a PNG or WebP image under 200 KB.' using errcode = '22023';
    end if;
    v_ts := now();
  else
    v_ts := null;
  end if;

  update user_profiles
     set signature_data = v_clean,
         signature_updated_at = v_ts
   where id = v_uid;

  if not found then
    raise exception 'User profile not found.' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'saved', v_clean is not null,
    'signature_updated_at', v_ts
  );
end $$;

revoke all on function public.save_my_signature(text) from public, anon;
grant execute on function public.save_my_signature(text) to authenticated;

-- 4. Update triggers to protect verifier/checker signatures & clear on un-verify/return -----------
create or replace function guard_dept_head_real_log_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_old jsonb;
  v_new jsonb;
  v_key text;
  v_allowed text[];
  v_bad text[] := '{}';
  v_is_self_undo boolean := false;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;

  v_role := current_role_name();
  if v_role not in ('manager', 'scheduler') then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' and tg_table_name = 'daily_activities' then
    v_is_self_undo :=
      old.status = 'verified'
      and new.status = 'submitted'
      and old.verified_by = auth.uid()
      and old.verified_at is not null
      and old.verified_at >= now() - interval '10 minutes'
      and coalesce(old.updated_at, old.verified_at) >= now() - interval '10 minutes'
      and new.verified_by is null
      and new.verified_at is null
      and new.verified_signature_data is null;
  end if;

  if v_role = 'scheduler' then
    if tg_op = 'INSERT' then
      raise exception 'Schedulers cannot create % records', tg_table_name using errcode = '42501';
    end if;
    if tg_op = 'DELETE' then
      raise exception 'Schedulers cannot delete % records', tg_table_name using errcode = '42501';
    end if;
    if tg_table_name is distinct from 'daily_activities' or coalesce(old.is_sample, false) then
      raise exception 'Schedulers can only verify, flag, or hold photos on real activity logs; % rows are read-only',
        tg_table_name using errcode = '42501';
    end if;

    v_allowed := array[
      'status', 'verified_by', 'verified_at', 'verified_signature_data',
      'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at'
    ];
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    for v_key in select key from jsonb_each(v_new) loop
      if v_key = 'updated_at' then
        continue;
      end if;
      if (v_new -> v_key) is distinct from (v_old -> v_key) and not (v_key = any (v_allowed)) then
        v_bad := v_bad || v_key;
      end if;
    end loop;

    if cardinality(v_bad) > 0 then
      raise exception 'Schedulers can only verify, flag, or hold photos on real activity logs; % rows are read-only (changed: %)',
        tg_table_name, array_to_string(v_bad, ', ')
        using errcode = '42501';
    end if;

    if new.status is distinct from old.status and new.status not in ('verified', 'flagged') and not v_is_self_undo then
      raise exception 'Schedulers may only verify or flag real activity logs' using errcode = '42501';
    end if;

    return new;
  end if;

  -- v_role = 'manager' (department head)
  if tg_op = 'INSERT' then
    if not coalesce(new.is_sample, false) then
      raise exception 'Department heads can only create sample logs, not real records (%)', tg_table_name
        using errcode = '42501';
    end if;
    return new;
  end if;

  if coalesce(old.is_sample, false) then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    raise exception 'Department heads can only delete sample logs, not real records (%)', tg_table_name
      using errcode = '42501';
  end if;

  v_allowed := case tg_table_name
    when 'daily_activities' then array[
      'status', 'verified_by', 'verified_at', 'verified_signature_data',
      'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at'
    ]
    when 'accomplishment_reports' then array[
      'status', 'checked_by', 'checked_at', 'checked_by_name',
      'checked_by_title', 'checked_signature_data', 'head_remarks'
    ]
    else array[]::text[]
  end;

  v_old := to_jsonb(old);
  v_new := to_jsonb(new);
  for v_key in select key from jsonb_each(v_new) loop
    if v_key = 'updated_at' then
      continue;
    end if;
    if (v_new -> v_key) is distinct from (v_old -> v_key) and not (v_key = any (v_allowed)) then
      v_bad := v_bad || v_key;
    end if;
  end loop;

  if cardinality(v_bad) > 0 then
    raise exception 'Department heads can only edit sample logs; real % rows are read-only (changed: %)',
      tg_table_name, array_to_string(v_bad, ', ')
      using errcode = '42501';
  end if;

  if tg_table_name = 'daily_activities'
     and new.status is distinct from old.status
     and new.status not in ('verified', 'flagged')
     and not v_is_self_undo then
    raise exception 'Department heads may only verify or flag real activity logs' using errcode = '42501';
  end if;

  if tg_table_name = 'accomplishment_reports'
     and new.status is distinct from old.status
     and new.status not in ('checked', 'returned') then
    raise exception 'Department heads may only check or return real accomplishment reports' using errcode = '42501';
  end if;

  return new;
end $$;

create or replace function touch_daily_activities_updated_at() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_manila_today date;
begin
  if auth.uid() is not null and current_role_name() not in ('admin', 'scheduler', 'manager') then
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

  if new.status is distinct from 'verified' then
    new.verified_signature_data := null;
  end if;

  if tg_op = 'INSERT' then
    new.received_at := now();
    if auth.uid() is not null
       and current_role_name() is distinct from 'admin'
       and not coalesce(new.is_sample, false) then
      v_manila_today := (now() at time zone 'Asia/Manila')::date;
      if new.activity_date < (v_manila_today - 14) or new.activity_date > v_manila_today then
        raise exception 'Activity date (%) must be within the last 14 days and not in the future (Manila date %)',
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

create or replace function guard_accomplishment_report_integrity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and current_role_name() not in ('admin', 'scheduler', 'manager') then
    if tg_op = 'INSERT' then
      if new.status not in ('draft', 'submitted') then
        raise exception 'Non-supervisors may only create draft or submitted accomplishment reports'
          using errcode = '42501';
      end if;
      if new.checked_by is not null or new.checked_at is not null or new.head_remarks is not null
         or new.checked_signature_data is not null then
        raise exception 'Non-supervisors cannot set review fields on insert'
          using errcode = '42501';
      end if;
      if new.assigned_head_id = auth.uid() then
        raise exception 'Submitters cannot assign themselves as reviewing head'
          using errcode = '42501';
      end if;
    elsif tg_op = 'UPDATE' then
      if old.status = 'checked' then
        raise exception 'Checked accomplishment reports cannot be modified'
          using errcode = '42501';
      end if;

      if old.assigned_head_id = auth.uid() and old.submitted_by is distinct from auth.uid() then
        if new.submitted_by is distinct from old.submitted_by then
          raise exception 'Accomplishment report submitter cannot be changed'
            using errcode = '42501';
        end if;
      else
        if new.status not in ('draft', 'submitted') then
          raise exception 'Only assigned department heads or supervisors can check or return reports'
            using errcode = '42501';
        end if;
        if new.assigned_head_id = auth.uid() then
          raise exception 'Submitters cannot assign themselves as reviewing head'
            using errcode = '42501';
        end if;
        if new.submitted_by is distinct from old.submitted_by then
          raise exception 'Accomplishment report submitter cannot be changed'
            using errcode = '42501';
        end if;
        if new.checked_by is distinct from old.checked_by
           or new.checked_at is distinct from old.checked_at
           or new.checked_by_name is distinct from old.checked_by_name
           or new.checked_by_title is distinct from old.checked_by_title
           or new.checked_signature_data is distinct from old.checked_signature_data
           or new.head_remarks is distinct from old.head_remarks then
          raise exception 'Only assigned department heads or supervisors can modify review fields'
            using errcode = '42501';
        end if;
      end if;
    end if;
  end if;

  if new.status is distinct from 'checked' then
    new.checked_signature_data := null;
  end if;

  return new;
end $$;
