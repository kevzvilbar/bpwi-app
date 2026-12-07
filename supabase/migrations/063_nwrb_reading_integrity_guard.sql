-- 063: NWRB monthly reading integrity guard
--
-- `nwrb_monthly_readings` feeds a regulatory water-extraction report, but 061 only protected the quarterly
-- submission row. Any operator could insert or update ANY reading (including `verified_by` / `verified_at`),
-- rewrite a month that a signed quarterly report already covers, and store a consumption figure that did not
-- match the dial readings. This migration closes those gaps with one BEFORE trigger:
--
--   1. Verification is server-stamped. Only admin/manager can verify or un-verify a reading, and the stamp is
--      always auth.uid() / now(): a client-supplied verified_by is ignored. New rows start unverified.
--   2. Editing a verified reading's values clears its verification (it must be re-checked).
--   3. `logged_by` cannot be spoofed: on a direct client write it is the caller.
--   4. A month covered by a SUBMITTED quarterly submission for the same source is locked: direct client
--      writes (insert / update of values / delete) are rejected with 42501. To correct it, an admin or manager
--      reopens the submission (status back to 'draft', which already wipes the submitted signature).
--      Verification stamps remain allowed on locked months.
--      Writes made by `sync_nwrb_reading_from_activity()` on a locked month are skipped (with a NOTICE) rather
--      than raised, so an operator can still save their daily activity log.
--   5. When both initial and final dial readings are present, final >= initial, and the source has no meter
--      replacement in that month, consumption is derived as final - initial (a mismatch beyond 0.01 m3 is
--      overwritten). Months with a meter replacement keep the client's split total.
--
-- Service-role / SQL-editor sessions (auth.uid() is null) and nested trigger writes (FK cascades, activity
-- sync) are not blocked by rules 1-3, so migrations and cascades keep working.

create or replace function public.nwrb_reading_period_locked(p_source_id uuid, p_year integer, p_month integer)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.nwrb_quarterly_submissions s
     where s.source_id = p_source_id
       and s.status = 'submitted'
       and s.period_start <= ((make_date(p_year, p_month, 1) + interval '1 month')::date - 1)
       and s.period_end >= make_date(p_year, p_month, 1)
  );
$$;

revoke all on function public.nwrb_reading_period_locked(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.nwrb_reading_period_locked(uuid, integer, integer) to service_role;

create or replace function public.guard_nwrb_monthly_reading() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_nested boolean := pg_trigger_depth() > 1;
  v_head boolean;
  v_values_changed boolean := false;
  v_verif_touched boolean := false;
  v_month_start date;
  v_month_end date;
  v_has_replacement boolean;
  v_derived numeric(14, 3);
begin
  -- Service role, SQL editor and migrations
  if auth.uid() is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not v_nested
       and public.nwrb_reading_period_locked(old.source_id, old.reading_year, old.reading_month) then
      raise exception 'NWRB reading for %-% is locked by a submitted quarterly report; reopen the submission first',
        old.reading_year, lpad(old.reading_month::text, 2, '0')
        using errcode = '42501';
    end if;
    return old;
  end if;

  v_head := current_role_name() in ('admin', 'manager');

  if tg_op = 'UPDATE' then
    -- activity_id is excluded on purpose: FK `on delete set null` and the activity sync detach it.
    v_values_changed := (
      new.source_id, new.reading_year, new.reading_month, new.reading_date,
      new.initial_m3, new.final_m3, new.consumption_m3, new.data_source,
      new.photo_url, new.notes, new.logged_by
    ) is distinct from (
      old.source_id, old.reading_year, old.reading_month, old.reading_date,
      old.initial_m3, old.final_m3, old.consumption_m3, old.data_source,
      old.photo_url, old.notes, old.logged_by
    );
  end if;

  -- 4. Locked months
  if (tg_op = 'INSERT' or v_values_changed)
     and (
       public.nwrb_reading_period_locked(new.source_id, new.reading_year, new.reading_month)
       or (tg_op = 'UPDATE'
           and public.nwrb_reading_period_locked(old.source_id, old.reading_year, old.reading_month))
     ) then
    if v_nested then
      raise notice 'NWRB reading for %-% is locked by a submitted quarterly report; activity sync skipped',
        new.reading_year, lpad(new.reading_month::text, 2, '0');
      return null;
    end if;
    raise exception 'NWRB reading for %-% is locked by a submitted quarterly report; reopen the submission first',
      new.reading_year, lpad(new.reading_month::text, 2, '0')
      using errcode = '42501';
  end if;

  -- 3. logged_by cannot be spoofed on direct writes
  if not v_nested then
    if tg_op = 'INSERT' then
      new.logged_by := auth.uid();
    elsif new.logged_by is distinct from old.logged_by then
      new.logged_by := auth.uid();
    end if;
  end if;

  -- 1. Server-stamped verification
  if tg_op = 'INSERT' then
    new.verified_by := null;
    new.verified_at := null;
  elsif new.verified_by is distinct from old.verified_by or new.verified_at is distinct from old.verified_at then
    if not v_head then
      new.verified_by := old.verified_by;
      new.verified_at := old.verified_at;
    elsif new.verified_by is not null or new.verified_at is not null then
      new.verified_by := auth.uid();
      new.verified_at := now();
      v_verif_touched := true;
    else
      v_verif_touched := true;
    end if;
  end if;

  -- 2. Changing values invalidates an earlier verification
  if tg_op = 'UPDATE' and v_values_changed and not v_verif_touched and old.verified_by is not null then
    new.verified_by := null;
    new.verified_at := null;
  end if;

  -- 5. Derived consumption
  if new.initial_m3 is not null and new.final_m3 is not null and new.final_m3 >= new.initial_m3 then
    v_month_start := make_date(new.reading_year, new.reading_month, 1);
    v_month_end := (v_month_start + interval '1 month')::date - 1;
    select exists (
      select 1
        from public.nwrb_meter_replacements r
       where r.source_id = new.source_id
         and r.date_replaced between v_month_start and v_month_end
    ) into v_has_replacement;

    if not v_has_replacement then
      v_derived := round(new.final_m3 - new.initial_m3, 3);
      if new.consumption_m3 is null or abs(new.consumption_m3 - v_derived) > 0.01 then
        new.consumption_m3 := v_derived;
      end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

revoke all on function public.guard_nwrb_monthly_reading() from public, anon, authenticated;
grant execute on function public.guard_nwrb_monthly_reading() to service_role;

drop trigger if exists trg_nwrb_monthly_readings_guard on public.nwrb_monthly_readings;
create trigger trg_nwrb_monthly_readings_guard
  before insert or update or delete on public.nwrb_monthly_readings
  for each row execute function public.guard_nwrb_monthly_reading();
