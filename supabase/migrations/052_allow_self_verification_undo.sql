-- 052: Allow schedulers and department heads to undo their own recent daily_activities verification (<= 10 minutes)
-- Preserves all role boundaries from 043_harden_role_boundaries_and_log_dates.sql while permitting
-- a reviewer who verified a real activity log within the last 10 minutes to revert it back to 'submitted'.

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
      and new.verified_at is null;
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

    v_allowed := array['status', 'verified_by', 'verified_at', 'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at'];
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
    when 'daily_activities' then array['status', 'verified_by', 'verified_at', 'review_note', 'photo_hold', 'photo_hold_by', 'photo_hold_at']
    when 'accomplishment_reports' then array['status', 'checked_by', 'checked_at', 'checked_by_name', 'checked_by_title', 'head_remarks']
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
