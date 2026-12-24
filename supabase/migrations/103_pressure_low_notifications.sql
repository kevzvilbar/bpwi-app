-- 103: notify when a far-end pressure reading is below the point's minimum.
-- The row lands in public.notifications, so it shows in the bell and is pushed by the
-- Web Push webhook (102). Recipients: the operator who logged it and the lead operator's login,
-- supervisors (admin, manager) and department heads (can_approve).
-- One alert per point per day per low spell: repeated low readings stay quiet, and a reading
-- that recovers and drops again alerts again.

create or replace function public.notify_on_low_pressure() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_psi numeric;
  v_min numeric;
  v_point uuid;
  v_recoveries int;
  v_logger text;
begin
  if coalesce(new.is_sample, false) or new.status not in ('submitted', 'verified') then
    return new;
  end if;
  -- Verifying or editing notes must not alert again: only a changed value or a newly counted log does.
  if tg_op = 'UPDATE' and old.status in ('submitted', 'verified')
     and old.details->'pressurePsi' is not distinct from new.details->'pressurePsi' then
    return new;
  end if;
  -- Old logs synced or corrected late are history, not an alarm.
  if new.activity_date < (now() at time zone 'Asia/Manila')::date - 1 then
    return new;
  end if;

  v_psi := (new.details->>'pressurePsi')::numeric;
  v_min := (new.details->>'minimumPsi')::numeric;
  v_point := (new.details->>'pressurePointId')::uuid;
  if v_psi is null or v_min is null or v_psi >= v_min then
    return new;
  end if;
  if not exists (select 1 from public.pm_locations l
                 where l.id = v_point and l.organization_id = new.organization_id and l.pressure_far_end) then
    return new;
  end if;

  -- Each normal reading earlier that day starts a new low spell.
  select count(*) into v_recoveries from public.daily_activities a
   where a.organization_id = new.organization_id and a.activity_type = 'pressure_monitoring'
     and a.activity_date = new.activity_date and a.id <> new.id
     and not coalesce(a.is_sample, false) and a.status in ('submitted', 'verified')
     and a.details->>'pressurePointId' = v_point::text
     and (a.details->>'pressurePsi')::numeric >= (a.details->>'minimumPsi')::numeric
     and coalesce(a.completed_at, a.created_at) <= coalesce(new.completed_at, new.created_at);

  select nullif(trim(full_name), '') into v_logger from public.user_profiles where id = new.logged_by;

  insert into public.notifications (organization_id, user_id, kind, title, body, href, dedupe_key)
  select new.organization_id, up.id, 'pressure_low',
         'Low pressure: ' || new.site_or_well,
         v_psi::text || ' PSI, minimum ' || v_min::text || ' PSI · ' || new.activity_date::text
           || coalesce(' · logged by ' || v_logger, ''),
         '/activities/pressure',
         'pressure_low:' || v_point::text || ':' || new.activity_date::text || ':' || v_recoveries::text
    from public.user_profiles up
   where up.organization_id = new.organization_id and up.is_active
     and (up.role in ('admin', 'manager') or up.can_approve
          or up.id = new.logged_by
          or (new.lead_operator_id is not null and up.operator_id = new.lead_operator_id))
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

  return new;
exception when others then
  -- An alert problem must never stop an operator's reading from being saved.
  raise warning 'notify_on_low_pressure failed for activity %: %', new.id, sqlerrm;
  return new;
end $$;

revoke all on function public.notify_on_low_pressure() from public, anon, authenticated;
grant execute on function public.notify_on_low_pressure() to service_role;

drop trigger if exists notify_on_low_pressure on public.daily_activities;
create trigger notify_on_low_pressure after insert or update on public.daily_activities
for each row when (new.activity_type = 'pressure_monitoring') execute function public.notify_on_low_pressure();

insert into public.setup_health_probes(migration_num, object_name, probe_kind, spec)
values (103, 'daily_activities.notify_on_low_pressure', 'trigger_exists',
        '{"table":"daily_activities","trigger":"notify_on_low_pressure"}')
on conflict (migration_num,object_name) do update set probe_kind=excluded.probe_kind, spec=excluded.spec;
